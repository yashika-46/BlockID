# BlockID demo: every tab, step by step

This guide walks through each tab in the top bar of BlockID, left to right, in plain words. For each tab it says which account to log in as, what to click, what you will see, what it means, and why a real organisation would care. Follow the tabs in this order once and every later tab has something to show.

## Before you start (15 minutes before the professor arrives)

Start from a fresh chain so the token numbers below match. Double-click **start-local.bat** in the project folder (or follow README Steps 2 to 6). It opens three windows named BlockID (blockchain, backend, website) and opens the app at http://localhost:3000. Keep those windows open.

In MetaMask, use the network Hardhat Local (RPC http://127.0.0.1:8545, chain ID 31337) and import the private keys of Hardhat accounts #0 to #5 from the blockchain window. Rename them as in the table. Always open the app at **http://localhost:3000**, not 127.0.0.1.

| # | MetaMask name | Role | Wallet address | DID (this is the login name) |
| --- | --- | --- | --- | --- |
| 0 | Admin | ADMIN | 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 | did:ethr:0x7a69:0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266 |
| 1 | Manager | MANAGER | 0x70997970C51812dc3A010C7d01b50e0d17dc79C8 | did:ethr:0x7a69:0x70997970c51812dc3a010c7d01b50e0d17dc79c8 |
| 2 | Auditor | AUDITOR | 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC | did:ethr:0x7a69:0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc |
| 3 | User1 | USER | 0x90F79bf6EB2c4f870365E785982E1f101E93b906 | did:ethr:0x7a69:0x90f79bf6eb2c4f870365e785982e1f101e93b906 |
| 4 | User2 | USER | 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 | did:ethr:0x7a69:0x15d34aaf54267db7d7c367839aaf71a00a2c6a65 |
| 5 | Newcomer | none yet | 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc | none until you register one |

You do not need to type these DIDs. The login page lists all six accounts at the bottom, and each has a **Use DID** button that fills the box for you. Keep User1's and User2's full addresses in a notepad: several tabs ask for an address to paste.

What the seed already created, so the screens are not empty:

| Token | Name | Kind | Holder |
| --- | --- | --- | --- |
| #0 | Security Clearance Level 2 | Credential (soulbound) | User1 |
| #1 | Auditor Accreditation | Credential (soulbound) | Auditor |
| #2 | Laptop BLK-0042 | Asset | User2 (already moved from User1 with Manager approval) |
| #3 | Design Tool Licence | Asset | User2 |

**"Log in as X" in this guide means:** click **Sign out** (top right), then do Step 0 with X's DID and X's MetaMask account.

## Step 0. Log in with your DID

**Log in as:** Admin (account #0).

**Do:**

1. Open http://localhost:3000. The page says **Sign in with your DID**, with one box labelled Your DID.
2. At the bottom, in the demo accounts list, click **Use DID** on the Admin row (#0). The box fills with did:ethr:0x7a69:0xf39f… and the page looks it up.
3. A card appears: Status **active**, Controlled by 0xf39F…2266 (Hardhat account #0, Admin), On-chain role **ADMIN**, In MetaMask **not connected**.
4. Click **Connect MetaMask** and pick the Admin account in MetaMask.
5. A green line says "0xf39F…2266 controls this DID and holds the Admin role." Click **Sign in as ADMIN** and sign the message in MetaMask.
6. You land on the Dashboard. The top bar shows the tabs and a purple **ADMIN** badge.

**Show two mistakes on purpose (30 seconds, very convincing):**

- Type the wallet address 0xf39Fd6e5… instead of the DID and click Continue. The page says "That is a wallet address, not a DID. Enter your DID; it looks like did:ethr:0x7a69:0x…".
- With the Manager account selected in MetaMask, enter the Admin's DID. A yellow warning says "MetaMask has 0x7099…79C8 selected, but this DID is controlled by 0xf39F…2266. Open MetaMask and switch to the account 0xf39F…2266". The sign-in button does not appear. Switch to Admin in MetaMask and the page turns green by itself.

**In plain words:** your DID is your username, and your MetaMask key is your password, except the key never leaves your computer. The website can only let you in if the key that signs is the one the blockchain records as the owner of that DID.

**Why it matters:** there is no password database to steal or phish. Typing someone else's DID gets you nowhere without their key. The signature is free (not a transaction), and the role shown comes from the blockchain, not from anything typed on the page.

**Optional, new employee (2 minutes):** on the login page click **Register a DID**. Pick the Newcomer account (#5) in MetaMask and click **Register my DID** (one free signature, then one transaction). The page shows "This account's DID (keep it, it is your login name): did:ethr:0x7a69:0x9965…". Click **Sign in with this DID**, then **Sign in**. The Dashboard shows Your Role **NONE**, and the bar only has Dashboard, Identity, Verify and Profile. The employee created their own identity, but has no permissions until the company gives a role (see Access Control).

## Tab 1. Dashboard

**Log in as:** Admin (you are already there after Step 0). Every role has this tab.

**Do:** look at the page; nothing to click yet.

**You will see:** four cards: Your Role **ADMIN**, DID Status **Registered**, Your Assets **0**, Total Assets **4**. Below them, Your DID Document with did:ethr:0x7a69:0xf39f… and its registration time, and Quick Actions buttons (View Profile, Manage Identities, Access Control, Audit Trail, Data Vault, Verify a Token).

**In plain words:** this is the home screen. It tells you who you are, what you are allowed to be, and how many company items exist on the blockchain.

**Why it matters:** none of these numbers come from a company database. The role and DID are read live from smart contracts, so if your role is taken away it disappears here at once. Tip: the Quick Actions change with the role. Show this later when you log in as the Auditor (only Audit Trail and View Assets) or a User (only My Assets and Data Vault).

## Tab 2. Identity

**Log in as:** Admin (every role has this tab).

**Do:**

1. Click **Identity**. The page is called Identity Management.
2. In the **Resolve DID** card, paste User1's address 0x90F79bf6EB2c4f870365E785982E1f101E93b906 and click **Resolve**.

**You will see:** DID: did:ethr:0x7a69:0x90f79bf6…, Status: **Active**, and the date it was created. The left card, **Update Your DID**, lets the logged-in person change the public key or service endpoint of their own DID. A User (not the Admin) also sees a red **Revoke My DID** button.

**In plain words:** a DID is a digital ID card that the person owns, not the company. Anyone can look up an ID card to check it exists and is still active, but only its owner can change it.

**Why it matters:** this follows the W3C DID standard (self-sovereign identity). The company cannot create, edit or fake an employee's identity, because only the employee's private key can. Do not click Revoke My DID during the demo: it is permanent and switches the person's role off.

## Tab 3. Assets

**Log in as:** Manager (account #1, DID did:ethr:0x7a69:0x70997970…). Only the Admin and Manager have this tab.

**Do:**

1. Click **Assets** (page title Credentials and Assets). On the right, **All Tokens (4)** lists the four seeded tokens, each with badges such as Credential, Soulbound, Metadata verified, its owner's DID and an ipfs:// address.
2. In **Issue a Token** on the left: Kind **Credential (soulbound)**, Recipient Address = User1's address, Name **Security Certificate**, Description anything, Category **Certificate**. Click **Mint** and confirm in MetaMask.
3. Do it again with Kind **Asset (transferable with approval)**, Recipient = User1, Name **Laptop DEMO-01**, Category **Hardware**. Click **Mint**.

**You will see:** a green "Success!" line with a transaction code each time, and the list grows to **All Tokens (6)**. Token #4 is the certificate, token #5 is the laptop. Each has a red **Revoke** button.

**In plain words:** the Manager hands out two kinds of digital items. A credential (like a certificate) is glued to the person forever. An asset (like a laptop) belongs to the person but can be handed on, with permission.

**Why it matters:** every item is an NFT, a one-of-a-kind record on the blockchain that cannot be copied or forged. Only a fingerprint (hash) of the description goes on-chain, so no personal details are public, and the badge Metadata verified proves the description was not edited. Leave this tab open in your mind: you come back here to approve a transfer in the next tab.

## Tab 4. My Assets

**Log in as:** User1 (account #3, DID did:ethr:0x7a69:0x90f79bf6…). Every role except a brand-new user has this tab.

**Do:**

1. Click **My Assets** (page title My Credentials and Assets). You see three cards: #0 Security Clearance Level 2, #4 Security Certificate (both marked Credential, Soulbound) and #5 Laptop DEMO-01 (Asset).
2. Point out that the two credentials have no transfer box. Only the laptop has a **Recipient** box.
3. On the Laptop DEMO-01 card, paste User2's address 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 and click **Request transfer**.
4. The card now says "Waiting for a Manager to approve the move to 0x15d3…6A65." with a **Cancel request** button.
5. Log in as Manager, open **Assets**. A new box **Transfer Requests (1)** shows "#5 Laptop DEMO-01: 0x90F7…b906 → 0x15d3…6A65". Click **Approve**.
6. Log in as User2 (account #4), open **My Assets**. Laptop DEMO-01 (#5) is now there, next to #2 and #3.

**In plain words:** your personal locker. You see only what belongs to you. A certificate can never leave you; a laptop can, but only if a manager agrees.

**Why it matters:** this is the four-eyes principle (separation of duties). One person alone cannot move company property: the holder asks, a manager approves, and both steps are logged. A stolen key on its own is not enough. Tip: the Manager's own My Assets page is empty ("No tokens assigned to your identity"), because the Manager issues items but does not own them.

## Tab 5. Access Control

**Log in as:** Admin first, then Manager. Only these two roles have this tab.

**Do, as Admin:**

1. Click **Access Control**. At the top a card says **Platform running** with a red **Pause** button. Below are four forms: Assign Role, Revoke Role, Add New User and Check Role. The Role list offers MANAGER, AUDITOR and USER.
2. If you did the optional Newcomer step: in **Assign Role** paste 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc, choose **USER**, click **Assign Role**. A green "Success!" appears.
3. In **Check Role** paste the same address and click **Check**. It now says Role: **USER**.

**Do, as Manager (the part that impresses):**

1. Log in as Manager, open **Access Control**. There is no Pause card, and the Role list now offers **only USER**: a Manager may hire ordinary users, not other managers or auditors.
2. Try to cheat: in **Revoke Role** paste the Auditor's address 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC and click **Revoke Role**. A red error says **"RBACManager: caller cannot revoke this role"**. The website sent the request; the blockchain itself refused it.

**Optional, emergency stop (1 minute):** as Admin click **Pause**; the card turns to Platform paused. Log in as Manager, try to Mint on the Assets tab: it fails with an error containing data="0xd93c0665" (the contract's "paused" code). Log back in as Admin and click **Unpause**.

**In plain words:** this is the HR and security office. It decides who is an Admin, Manager, Auditor or User. Each role can only do what its job needs, and the rules are written into the blockchain, not into the website.

**Why it matters:** in most companies the rules live in a web server, so a hacked admin session or a direct API call skips them. Here even a request sent straight to the blockchain hits the same rule (least privilege, role-based access control). The Pause button is the incident-response switch: during an attack everything freezes, and only the Admin can take privileges away.

## Tab 6. Audit Trail

**Log in as:** Auditor (account #2, DID did:ethr:0x7a69:0x3c44cddd…). Only the Admin and Auditor have this tab; the Manager does not.

**Do:**

1. Click **Audit Trail**. The top says about 20 to 25 events and **Export CSV**, with the line "From the indexer: final up to block #…, chain head #…. Events less than 5 blocks deep are marked unconfirmed."
2. Scroll. Every card shows what happened, the DID involved, date and time, block number, **Actor** (who did it), **Subject** (to whom), the token number and a transaction code. Your own actions from the earlier tabs are at the top: Transfer Approved, Transfer Requested, Asset Minted, Credential Minted, Role Assigned, DID Registered (and Platform Paused / Unpaused if you did the emergency stop).
3. In the first drop-down choose **Transfer Approved** and click **Filter**. Two events remain: the seeded laptop #2 and your laptop #5, both with Actor 0x7099…79C8 (the Manager).
4. Click **Export CSV**. A spreadsheet downloads with the columns entryId, action, actor, subject, tokenId, did, details, timestamp, block, txHash, confirmed.

**In plain words:** a CCTV recording of everything anyone ever did in the system, which nobody can rewind or edit, not even the Admin.

**Why it matters:** in a normal company a rogue admin can delete log lines. Here each entry is a blockchain event with a transaction code anyone can check, so no one can later say "I never did that". The Auditor can read everything but change nothing, which is exactly how an audit function should work. The CSV is for compliance teams (ISO 27001, SOX, GDPR accountability). "Unconfirmed" is normal for the newest entries; they turn confirmed after 5 more blocks.

## Tab 7. Credentials

**Log in as:** Manager to issue, then User1 to receive. Admin, Manager, Auditor and User all have this tab, but only the Admin and Manager see the issue form.

**Do, as Manager:**

1. Click **Credentials** (page title Verifiable Credentials).
2. In **Issue a credential**: paste User1's address, choose **Security clearance**, and fill the claim values employeeName **Asha Verma**, clearanceLevel **Level 2**, scope **Data centre**.
3. Click **Sign and issue**. MetaMask asks twice: first a free signature (the credential itself), then one transaction (it records the credential's fingerprint on the blockchain).
4. A green line says "Issued and anchored. Hash 0x…". The **Issued credentials** table shows Security clearance, holder 0x90F7…b906, status **Valid**, and a **Revoke** button. Note: the Manager sees type, holder and status only, never the claims.

**Do, as User1:**

1. Open **Credentials**. Under **My credentials** the Security clearance card is **Valid**, "by did:ethr:0x7a69:0x70997970…" (the Manager), with the three claims.
2. Click **Download JSON** (the file the employee would email to a new employer), then click **Verify**. The verify page opens and shows **VALID** with a list of green ticks (signature well formed, hash anchored, issuer DID matches, not revoked, and so on).

**Optional tamper test:** open the downloaded JSON in Notepad, change Level 2 to Level 5, save, and on Verify → Verifiable Credential (JSON) click **Upload JSON** and **Verify credential**. It shows **NOT ISSUED HERE** with a red cross on "Hash is anchored". Optional revoke: as Manager click **Revoke** in the table; verifying the original file then shows **REVOKED**.

**In plain words:** a digital certificate the employee carries in their pocket. Anyone can check it in seconds without phoning the issuer. Change one letter and it fails; if the issuer cancels it, everyone sees that at once.

**Why it matters:** fake degrees and clearance letters are a real hiring risk. This uses the W3C Verifiable Credentials 2.0 standard. Only the fingerprint goes on the blockchain, so the personal claims stay private and the holder decides who sees them. The Auditor only sees their own (empty) list here.

## Tab 8. Vault

**Log in as:** Manager to store, then User1 to open. Admin, Manager and User have this tab; the Auditor does not.

**Do, as Manager:**

1. Click **Vault** (page title Personal Data Vault).
2. In **Store an employee record**: User1's address, Label **HR onboarding record**, Full name **Asha Verma**, Employee ID **EMP-1042**, Department **Security Operations**, Notes **Passport number on file**. Click **Encrypt and store**.
3. A green line says "Stored for 0x90F7…b906. Commitment 0x…".
4. In **An employee's records** paste User1's address and click **List**. The Manager sees only the label, the date and a long commitment code, with an **Erase** button and **no Open button**: "Contents open for the employee alone."

**Do, as User1:**

1. Open **Vault**. Under **My records** the HR onboarding record has **Open** and **Erase**.
2. Click **Open**. The name, employee ID, department and notes appear, plus a salt code.
3. Optional: click **Erase** and accept the warning. The record shows **Erased** and can never be read again.

**In plain words:** a locked safe for personal details. HR can put papers in, but only the employee has the key to read them, and the employee can have them shredded.

**Why it matters:** personal data must never go on a blockchain, because a blockchain can never forget. So it is kept off-chain, encrypted with its own key per record (AES-256-GCM). Even the Manager who stored it cannot read it back. Erasing destroys the key, which is the GDPR "right to be forgotten" done by crypto-shredding.

## Tab 9. Verify

**Log in as:** nobody. This tab works for everyone, even without signing in. For the best effect open a private browser window (no MetaMask) at http://localhost:3000/verify, or use the link "Verify a token" at the bottom of the login page.

**Do:**

1. The page is called **Verify a credential or asset** and has two sub-tabs: **Token ID** and **Verifiable Credential (JSON)**.
2. Type **0** and click **Verify**. You see CREDENTIAL (SOULBOUND) · #0, Security Clearance Level 2, a green **VALID** badge, the holder's DID, "Metadata matches the on-chain hash" and a History of one line: credential minted, with block number and who did it.
3. Type **5** and click **Verify**. You see ASSET · #5, Laptop DEMO-01, **VALID**, holder DID did:ethr:0x7a69:0x15d34aaf… (User2), and the full History: asset minted, transfer requested, transfer approved.
4. The second sub-tab checks a credential file, as shown in the Credentials tab.

**In plain words:** the public reception desk. A security guard, a partner company or a future employer can check any badge or asset without an account and without calling HR.

**Why it matters:** checking is open to everyone, but changing is restricted. A forged badge fails, and a revoked badge shows REVOKED at once, everywhere. The history makes the life of each item visible: who issued it, who moved it, who approved it.

## Tab 10. Profile

**Log in as:** anyone; use User1. Every role has this tab. (It is to the right of Verify; scroll the bar sideways if your screen is narrow.)

**Do:** click **Profile**. Click **↻ Refresh** if you want to show it is read live.

**You will see:** a Wallet card with Address 0x90F79bf6…, Chain ID **31337**, Role **USER**; and a DID Document card with the DID, the public key (shortened), Service Endpoint https://example.com/user1, Status **Active**, and the Registered and Updated times.

**In plain words:** your ID card, as the blockchain sees it right now.

**Why it matters:** the DID document is the standard W3C record that other systems use to check your signatures. It holds no name, email or personal data, only a public key and an optional web address, so it can be public safely. Sign out from the top right to finish.

## Which tabs each role sees

The bar changes with the role, because each role only gets the tools its job needs. Showing this table, then logging in as two different roles, proves it in under a minute.

| Tab | Admin | Manager | Auditor | User | New user (no role) |
| --- | --- | --- | --- | --- | --- |
| Dashboard | Yes | Yes | Yes | Yes | Yes |
| Identity | Yes | Yes | Yes | Yes | Yes |
| Assets | Yes | Yes | No | No | No |
| My Assets | Yes | Yes | Yes | Yes | No |
| Access Control | Yes | Yes (USER role only) | No | No | No |
| Audit Trail | Yes | No | Yes | No | No |
| Credentials | Yes (can issue) | Yes (can issue) | Yes (own only) | Yes (own only) | No |
| Vault | Yes (can store) | Yes (can store) | No | Yes (own only) | No |
| Verify | Yes | Yes | Yes | Yes | Yes, even signed out |
| Profile | Yes | Yes | Yes | Yes | Yes |

Hiding a tab is only the visible layer. The smart contracts and the backend check the same rules again, so a hidden button cannot be reached another way (see the Manager's refused Revoke in Access Control).

## Talking script

One or two sentences per tab, to say while you click.

- **Opening:** "In a normal company one database admin could quietly change anyone's identity, permissions or records and delete the evidence. BlockID moves those rules into smart contracts on a blockchain, so nobody, not even the Admin, can skip them, and every change is recorded forever."
- **Login:** "There is no password. My DID is my username, and I prove it is mine by signing with my private key. If I type someone else's DID, the page refuses because my key does not match."
- **Dashboard:** "My role and identity are read live from the blockchain, not from a database."
- **Identity:** "The employee owns this ID, not the company. Anyone can check it is active; only the owner can change it."
- **Assets:** "The Manager issues a certificate that is glued to the person, and a laptop that can only move with approval. Only a fingerprint goes on-chain, never personal details."
- **My Assets:** "The employee asks to hand over the laptop; it moves only after a Manager approves. Two people, two steps, both logged."
- **Access Control:** "The Manager tries to remove the Auditor. The website lets the Manager press the button, but the blockchain says no."
- **Audit Trail:** "Everything we just did is here: who, what, to whom, when, with a transaction code anyone can check. The Auditor can read it all and change nothing."
- **Credentials:** "A W3C digital certificate. Anyone can verify it in seconds; change one letter and it fails; revoke it and everyone sees that at once."
- **Vault:** "Personal data never touches the blockchain. It is encrypted; even the Manager who stored it cannot read it back. Erase destroys the key."
- **Verify:** "No login needed. A guard or another company can check a badge instantly."
- **Profile:** "My public ID card as the blockchain sees it: a key and an address, no personal data."
- **Close:** "Identity without a central database, access control no insider can bypass, and an audit trail no one can rewrite, with privacy built in."

## Likely professor questions

| Question | Short answer |
| --- | --- |
| What is a DID? | A Decentralized Identifier (W3C standard), here did:ethr:0x7a69:\<address>. It is an ID the person owns through their private key, not an account the company creates. |
| Why log in with a DID and not a password? | Nothing secret is stored on the server, so there is nothing to steal. The login is a free signature (Sign-In with Ethereum, EIP-4361) with a one-time code that expires in 5 minutes. |
| What if I type someone else's DID? | The page shows which account controls it. Without that account's key in MetaMask you cannot sign, so you cannot get in. The server checks the same thing again. |
| Why blockchain and not a normal database with logs? | A database admin can edit rows and delete logs. Here the rules are smart-contract code and the history is permanent, so no single person can change either. |
| Is personal data on the blockchain? | No. Only addresses, DIDs and fingerprints (hashes). Personal details are in the encrypted Vault, and credential claims stay with the holder. |
| What stops a Manager from abusing power? | The contract limits each role: a Manager can only grant USER, cannot read the audit trail, and cannot open vault records. Every action is in the Audit Trail. |
| What if a key is stolen? | The Admin can Pause everything and revoke the stolen key's role and items. A user can rotate their DID to a new key, or two of three guardians can recover it. |
| Why are credentials soulbound? | A qualification belongs to one person. If it could move it could be sold or lent. |
| Can the audit trail be faked? | No. The backend only copies blockchain events for fast search; each has a transaction code anyone can check on-chain. If the backend is down, the page reads the chain directly. |
| Who pays for transactions? | On this local test chain the coins are free test ETH. Logging in and signing a credential are always free. |
| Is it tested? | Yes: 227 automated tests, eight real attack demos, and Slither and Mythril scans (see [docs/phase5/security-evidence.md](phase5/security-evidence.md)). |

## If something goes wrong

| Problem | Fix |
| --- | --- |
| You are back on the login page after refreshing or typing a URL | A reload signs you out. Log in again with the DID and use the tabs, not the address bar. |
| Yellow warning "MetaMask has … selected, but this DID is controlled by …" | Switch MetaMask to the account named in the warning; the page updates by itself. |
| "There is no active DID … on this chain" | Typo, or the chain was restarted. Use the **Use DID** buttons, or run start-local.bat again. |
| "The backend is not running" | The BlockID backend window was closed. Run npm run backend. |
| Mint fails with 0xd93c0665 | The platform is paused. Admin → Access Control → Unpause. |
| Token numbers differ from this guide | The chain was not fresh or the order differed. Read the numbers off the cards. |
| MetaMask transaction stuck after restarting the chain | MetaMask → Settings → Advanced → Clear activity tab data, for each account. |

## What was checked

On 11 December 2026 every step in this tab was clicked through on a fresh copy of main (with the DID login from PR 12), in this order, on a cloud Linux machine with a test wallet standing in for MetaMask. The texts, numbers and error messages above are copied from that run: all ten tabs for each role, the two login mistakes, the Newcomer registration, the refused Manager revoke, pause and unpause, the CSV export, issuing, tamper-checking and revoking a credential, and storing, opening and erasing a vault record. npx hardhat test gave 227 passing.

Not checked here: the real MetaMask pop-ups and their wording, and the Windows launcher start-local.bat. They follow the README but could not be run on this machine.

Key rotation, guardian recovery and the Safe admin handover have no tab in the app; they are shown with the scripts in the README's Phase 2 section. The security evidence is in [docs/phase5/security-evidence.md](phase5/security-evidence.md).
