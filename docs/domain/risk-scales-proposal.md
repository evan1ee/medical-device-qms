# Proposed risk scales and acceptability criteria

**Status:** PROPOSED for OD-3. The Risk Owner has not confirmed it. The numbers are starting points and do not come from company data. Don't use them for a real risk before they are confirmed and released as the Risk Plan.

Once confirmed, the Risk Owner enters them as the Risk Plan. From then on the released Risk Plan is the only source, and this page is deleted.

## Severity of harm

| Level | Name | Meaning |
|---|---|---|
| 1 | Negligible | Inconvenience or passing discomfort |
| 2 | Minor | Temporary injury, no treatment needed |
| 3 | Serious | Injury needing medical or surgical treatment |
| 4 | Critical | Permanent or life-threatening injury |
| 5 | Catastrophic | Death |

## Probabilities

A value on a border belongs to the higher level.

| Level | Hazardous situation, per use | Situation leads to harm | Resulting harm, per use |
|---|---|---|---|
| 1 | Below 1 in 100,000 | Below 0.1 % | Below 1 in 1,000,000 |
| 2 | From 1 in 100,000 | From 0.1 % | From 1 in 1,000,000 |
| 3 | From 1 in 10,000 | From 1 % | From 1 in 100,000 |
| 4 | From 1 in 1,000 | From 10 % | From 1 in 10,000 |
| 5 | 1 in 100 or more | 50 % or more | 1 in 1,000 or more |

## How the two probabilities combine

The highest values of both bands are multiplied. The highest value of level 5 counts as 100 %. The result is the level of resulting harm.

| Situation \ leads to harm | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| **1** | 1 | 1 | 1 | 2 | 2 |
| **2** | 1 | 1 | 2 | 3 | 3 |
| **3** | 1 | 2 | 3 | 4 | 4 |
| **4** | 2 | 3 | 4 | 5 | 5 |
| **5** | 4 | 5 | 5 | 5 | 5 |

## What is acceptable

| Severity \ probability of harm | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| **1 Negligible** | Yes | Yes | Yes | Yes | No |
| **2 Minor** | Yes | Yes | Yes | No | No |
| **3 Serious** | Yes | Yes | No | No | No |
| **4 Critical** | Yes | No | No | No | No |
| **5 Catastrophic** | Yes | No | No | No | No |

A residual risk that is not acceptable needs a benefit-risk justification. An acceptable one still needs a reason why it is not reduced further (RSK-7).

## What the Risk Owner should check

- **Critical and catastrophic are treated the same.** Is that intended, or should death never be acceptable without a justification?
- **Low levels need a basis.** A small test cannot show 1 in 100,000. The Risk Owner should say what counts, such as complaint data, standards or process validation.
- **Level 5 is very cautious.** Because its highest value is 100 %, a situation in 1 of 100 uses gives at least level 4, even if it almost never leads to harm.
- **Counting per use** assumes that each device is used once.
- **Delayed or repeated procedures** are not named in the severity scale. They must be rated by the injury they cause.
- **The basis for the criteria** must be stated, such as standards, similar devices and the state of the art. The regulatory lead should confirm it.
- **Chosen instead of:** a severity scale with delayed care, counting per device or per year, words without numbers, midpoints of bands, and a stricter and a more tolerant acceptability table.
