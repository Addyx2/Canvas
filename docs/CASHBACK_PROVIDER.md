# Cashback provider connection

Peak Cashbacks pay carers a flat rate back at partner stores. A **cashback
provider** (a card-linked offers company) tracks the purchases; Canvas never
sees a card number. This is the contract any provider can use: no provider is
chosen yet, and nothing here is specific to one.

## Setting up

1. Aultrum staff connect the provider in the console (**Aultrum → Cashbacks →
   Cashback provider**) with its name and its card-linking page (https).
2. Canvas shows, once, the **event address** and the **signing secret**
   (`cbs_…`). Give both to the provider. The secret is stored encrypted and is
   not shown again; to replace it, connect the provider again and pause the old one.
3. For each partner store, enter the provider's own reference for that store
   (**Provider's store reference**). Purchases are matched on it.

Carers link with the newest active provider. Pausing a provider stops its
reports being accepted.

## Linking a card

When a carer taps **Link a card** in Peak, Canvas opens the provider's page:

```
<card-linking page>?ref=cbl_…&return=<Canvas>/cashback/linked
```

- `ref` is an opaque reference for that carer with that provider. It carries no
  name, employer or personal detail. Keep it with the card you link.
- `return` is where to send the carer when they're done.

The carer enters card details on the provider's page only. Canvas keeps the
reference and, if sent, the last four digits, so Peak can say "Card ending
4242 linked".

## Reporting to Canvas

`POST /api/cashback/providers/{id}/events` with a JSON body, signed:

```
Cashback-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
```

Signatures older than five minutes are refused. Every body is
`{ "type": "…", "data": { … } }`:

| type | data | effect |
| --- | --- | --- |
| `card.linked` | `ref`, `last4?` (4 digits) | Marks the carer's card linked. |
| `card.removed` | `ref` | Marks it removed. |
| `purchase.made` | `ref`, `transactionId`, `merchantRef`, `amountPence`, `currency` (`GBP`), `at` (ISO time) | Records cashback at the store's rate, **on its way**. |
| `purchase.confirmed` | `transactionId` | The return window has passed: **due**. |
| `purchase.refunded` | `transactionId` | **Returned**: no cashback. |
| `cashback.paid` | `transactionIds[]` | **Paid** (confirming first if needed). |

Rules:

- A `transactionId` counts once. Sending the same purchase again is harmless.
- A purchase at a store that isn't a partner, or is paused, is answered `200`
  with `ignored` and **nothing is stored**.
- Responses: `200` done; `400` body not understood; `401` bad or old
  signature, or the provider is paused; `404` unknown `ref`.
- Retry on network errors and `5xx`, not on `4xx`.

## What never comes to Canvas

Card numbers, expiry dates, security codes, bank details, or what was bought.
Only the amount, the store and the date, for the carer's own cashback. Managers
and employers never see a carer's cashback.
