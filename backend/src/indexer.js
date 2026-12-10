/**
 * Event indexer: copies PlatformCore AuditEntry and AssetNFT Transfer events into the
 * database so the audit dashboard and the public verifier never scan the chain.
 *
 * Reorg handling (architecture: "waits 5 confirmations"):
 *  - Blocks at least `confirmations` deep are final. Their events are written once with
 *    confirmed = true and the cursor (block number + hash) moves forward.
 *  - The newer blocks form the reorg window. Their events are shown as unconfirmed and are
 *    deleted and re-read on every poll, so a reorg inside the window simply replaces them.
 *  - If the cursor block's hash no longer matches the chain (a local node restart, or a
 *    reorg deeper than the window), everything is dropped and rebuilt from the deploy
 *    block. The index is a cache of the chain and can always be rebuilt.
 */
const { AUDIT_ACTIONS, NO_TOKEN } = require("./chain");

const CHUNK = 2000; // blocks per eth_getLogs request

class Indexer {
  constructor({ db, chain, confirmations = 5, log = () => {} }) {
    this.db = db;
    this.chain = chain;
    this.confirmations = confirmations;
    this.log = log;
    this.coreIface = chain.platformCore.interface;
    this.nftIface = chain.assetNFT.interface;
    this.coreAddress = chain.addresses.PlatformCore.toLowerCase();
    this.nftAddress = chain.addresses.AssetNFT.toLowerCase();
    this.auditTopic = this.coreIface.getEvent("AuditEntry").topicHash;
    this.transferTopic = this.nftIface.getEvent("Transfer").topicHash;
    this._running = null;
  }

  async state() {
    const { rows } = await this.db.query("SELECT * FROM indexer_state WHERE id = 1");
    return rows[0] || null;
  }

  /** Status for the dashboard. */
  async status() {
    const s = await this.state();
    return {
      confirmations: this.confirmations,
      confirmedBlock: s ? Number(s.confirmed_block) : null,
      headBlock: s ? Number(s.head_block) : null,
      updatedAt: s ? s.updated_at : null
    };
  }

  async _reset(chainId) {
    const start = this.chain.deployBlock - 1;
    await this.db.transaction(async (tx) => {
      await tx.query("DELETE FROM audit_entries");
      await tx.query("DELETE FROM token_transfers");
      await tx.query("DELETE FROM indexer_state");
      await tx.query(
        `INSERT INTO indexer_state (id, chain_id, core_address, confirmed_block, confirmed_hash, head_block)
         VALUES (1, $1, $2, $3, NULL, 0)`,
        [chainId, this.coreAddress, start]
      );
    });
  }

  /** One pass. Safe to call repeatedly; concurrent calls share the same pass. */
  poll() {
    if (!this._running) {
      this._running = this._poll().finally(() => {
        this._running = null;
      });
    }
    return this._running;
  }

  async _poll() {
    const provider = this.chain.provider;
    const chainId = await this.chain.chainId();
    let state = await this.state();

    // A new deployment or another chain: start over.
    if (!state || Number(state.chain_id) !== chainId || state.core_address !== this.coreAddress) {
      await this._reset(chainId);
      state = await this.state();
    }

    const head = await provider.getBlockNumber();
    let cursor = Number(state.confirmed_block);

    // Is the last confirmed block still part of the chain?
    if (state.confirmed_hash) {
      const block = cursor <= head ? await provider.getBlock(cursor) : null;
      if (!block || block.hash !== state.confirmed_hash) {
        this.log(`indexer: block ${cursor} changed under us (chain reset or deep reorg); rebuilding`);
        await this._reset(chainId);
        state = await this.state();
        cursor = Number(state.confirmed_block);
      }
    }

    const safe = head - this.confirmations; // newest block that counts as final

    // 1. Final blocks, written once.
    while (cursor < safe) {
      const to = Math.min(cursor + CHUNK, safe);
      const logs = await this._logs(cursor + 1, to);
      const toBlock = await provider.getBlock(to);
      await this.db.transaction(async (tx) => {
        // These blocks may have rows from an earlier poll, when they were still in the window.
        await tx.query("DELETE FROM audit_entries WHERE block_number BETWEEN $1 AND $2", [cursor + 1, to]);
        await tx.query("DELETE FROM token_transfers WHERE block_number BETWEEN $1 AND $2", [cursor + 1, to]);
        await this._insert(tx, logs, true);
        await tx.query(
          "UPDATE indexer_state SET confirmed_block = $1, confirmed_hash = $2, updated_at = now() WHERE id = 1",
          [to, toBlock.hash]
        );
      });
      cursor = to;
    }

    // 2. The reorg window, rebuilt on every pass.
    const windowLogs = head > cursor ? await this._logs(cursor + 1, head) : [];
    await this.db.transaction(async (tx) => {
      await tx.query("DELETE FROM audit_entries WHERE block_number > $1", [cursor]);
      await tx.query("DELETE FROM token_transfers WHERE block_number > $1", [cursor]);
      await this._insert(tx, windowLogs, false);
      await tx.query("UPDATE indexer_state SET head_block = $1, updated_at = now() WHERE id = 1", [head]);
    });

    return { head, confirmedBlock: cursor };
  }

  async _logs(fromBlock, toBlock) {
    if (toBlock < fromBlock) return [];
    const [audit, transfers] = await Promise.all([
      this.chain.provider.getLogs({
        address: this.coreAddress,
        topics: [this.auditTopic],
        fromBlock,
        toBlock
      }),
      this.chain.provider.getLogs({
        address: this.nftAddress,
        topics: [this.transferTopic],
        fromBlock,
        toBlock
      })
    ]);
    return [...audit, ...transfers];
  }

  async _insert(tx, logs, confirmed) {
    for (const log of logs) {
      const address = log.address.toLowerCase();
      if (address === this.coreAddress) {
        const ev = this.coreIface.parseLog(log);
        const a = ev.args;
        const action = Number(a.action);
        await tx.query(
          `INSERT INTO audit_entries (tx_hash, log_index, block_number, block_hash, entry_id, action,
             action_name, actor, subject, token_id, did, details, ts, confirmed)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (tx_hash, log_index) DO NOTHING`,
          [
            log.transactionHash,
            log.index,
            log.blockNumber,
            log.blockHash,
            Number(a.entryId),
            action,
            AUDIT_ACTIONS[action] || `ACTION_${action}`,
            a.actor.toLowerCase(),
            a.subject.toLowerCase(),
            a.tokenId === NO_TOKEN ? null : a.tokenId.toString(),
            a.did,
            a.details,
            Number(a.timestamp),
            confirmed
          ]
        );
      } else if (address === this.nftAddress) {
        const ev = this.nftIface.parseLog(log);
        await tx.query(
          `INSERT INTO token_transfers (tx_hash, log_index, block_number, block_hash, token_id,
             from_address, to_address, confirmed)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
           ON CONFLICT (tx_hash, log_index) DO NOTHING`,
          [
            log.transactionHash,
            log.index,
            log.blockNumber,
            log.blockHash,
            ev.args.tokenId.toString(),
            ev.args.from.toLowerCase(),
            ev.args.to.toLowerCase(),
            confirmed
          ]
        );
      }
    }
  }

  /** Polls every `intervalMs` until stop() is called. */
  start(intervalMs = 2000) {
    const tick = async () => {
      try {
        await this.poll();
      } catch (e) {
        this.log(`indexer: ${e.message}`);
      }
      if (!this._stopped) this._timer = setTimeout(tick, intervalMs);
    };
    this._stopped = false;
    tick();
  }

  stop() {
    this._stopped = true;
    clearTimeout(this._timer);
    return this._running || Promise.resolve();
  }
}

module.exports = { Indexer };
