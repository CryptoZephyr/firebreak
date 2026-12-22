# Firebreak product video script

Approved script, about 3 minutes. Voice: Kokoro am_michael at 1.10, 0.7 s between scenes, burned-in captions, 1920x1080. "Stellar Testnet · unaudited" stays as small text on screen and is not spoken.

## 1. Story

- **Show:** Text card. On screen: "tTBILL · test token · $1 each" when 500 first appears.
- **Say:** "You put 500 treasury bill tokens into a lending pool, worth 500 dollars. One morning you can't take them out, because of a borrower you've never met."

## 2. The size of it, and what a clawback is

- **Show:** Text card. Sources on screen: Stellar, December 17, 2026 for $6B, and RedStone, October 16, 2026 for 97.8% of $1.16B.
- **Say:** "Real-world assets on Stellar just passed six billion dollars. The companies that issue them can freeze your tokens, so they can't move, or take them back, which is called a clawback. Of the 1.16 billion issued as classic Stellar assets, 97.8 percent allow it."

## 3. Why pools break

- **Show:** Diagram of one shared pool: freeze locks both borrowers, clawback takes 400 from the shared balance.
- **Say:** "Lending pools aren't built for that. They keep everyone's tokens at one address. So when the issuer freezes one borrower, everyone gets locked out. And when it claws back 400 tokens, the shared balance takes the loss, with nothing to show whose loan it was."

## 4. What a pod is

- **Show:** Landing page, zoom to the Pod #1 card.
- **Say:** "Firebreak gives every borrower their own pod. A pod is a small contract that holds one person's collateral and nobody else's. It has its own address, so a clawback on one pod can't touch another."

## 5. Who it's for

- **Show:** Three cards: lending teams, issuers, borrowers.
- **Say:** "It's for lending teams that accept these assets, issuers who need to act on one borrower only, and borrowers who shouldn't pay for someone else's problem."

## 6. The recording

- **Show:** Wallet flow on My Pod: create, approve, deposit 500, borrow 100, repay, withdraw. Wallet popups cut, wallet address masked, sped up.
- **Say:** "Here's how it works on Testnet. You create a pod, it gets approved, and it turns active. You deposit 500 test tokens, priced at a dollar each, and borrow up to half. You borrow 100, repay it, and take all 500 tokens back. Past 75 percent, a loan can be liquidated."

## 7. Stellar features

- **Show:** Landing page "How it's built", zoom to each CAP row as it is named.
- **Say:** "Firebreak uses three newer Stellar features. CAP-85 lets all the pods share the same code. CAP-87 adds a quantum-safe signature, so a stolen admin key alone can't change that code. CAP-84 gives each loan its own repayment address, so payments reach the right loan."

## 8. Pinning and asset types

- **Show:** Pin row on My Pod, then the rwaXAU view in the Attack Lab.
- **Say:** "You can also pin your pod, which locks its code so upgrades skip it. And it works with classic Stellar assets and OpenZeppelin's regulated tokens."

## 9. Stellar developers

- **Show:** Docs Quickstart: Rust option, then TypeScript option.
- **Say:** "And if you're a developer building with real-world assets on Stellar, you don't have to start from zero. Add pods to your own app with five Rust calls, or use the TypeScript client."

## 10. Clawback replay

- **Show:** Attack Lab replay, labelled "Recorded run, Stellar Testnet".
- **Say:** "Now here's a real clawback we ran on Stellar testnet. The issuer freezes the other borrower, and in the shared pool you're blocked too. Then the issuer takes 400 tokens. The pool can only give you 300 of your 500."

## 11. Blend test

- **Show:** Results card: shared pool 300, Blend v2 test pool 100, Firebreak pod 500. Caveat on screen: a pool we deployed on Blend's unmodified v2 code, with our asset and our oracle price, borrowing not tested.
- **Say:** "We ran it on Blend's lending code too, with another test token, in a test pool we set up. The other borrower withdrew first, and you got back 100 of your 500. Any shared pool has that risk. Blend's code did nothing wrong."

## 12. Your result

- **Show:** Attack Lab step 3, then the withdrawal transaction b751752e...cc2dd on Stellar Expert, held about 6 seconds.
- **Say:** "With Firebreak, only the other borrower's pod is hit. It goes into quarantine, so it's locked, and the loss is recorded on that loan only. You withdraw all 500 tokens. That's the real transaction."

## 13. Close

- **Show:** Wordmark, headline and link.
- **Say:** "One frozen borrower shouldn't cost everyone else. On Stellar, with Firebreak, it doesn't. Try it at the link below."
