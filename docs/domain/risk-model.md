# Risk model

FMEA is the master risk record. A standard FMEA starts from failures, so this model adds what is needed to cover harm that occurs without one. See [ADR-004](../adr/ADR-004-fmea-risk-model.md).

## Objects

| Object | Purpose |
|---|---|
| **Risk Plan** | Scope, severity and probability scales, acceptability criteria, review needs |
| **Hazard** | One hazard considered for the product, covered by an FMEA line or justified as not applicable. Together they form the Hazard List |
| **FMEA** | Collection of lines for a product, subsystem or process; type is design, process or use |
| **FMEA Line** | One analyzed path to one harm; revised and linked individually |
| **Risk Control** | One measure that reduces risk |
| **Control Conclusion** | One human conclusion that one control is implemented, or effective |
| **Overall Residual Risk Evaluation** | Human judgment on the product as a whole |
| **Rating Mapping** | What the old ratings of one imported FMEA mean on the scales of one Risk Plan revision |

All are Controlled Items.

## FMEA line

```text
function or step → trigger → cause → hazardous situation → harm
                 → initial risk → controls → residual risk
```

- **Trigger** is a failure, a use error, or *normal use with no failure*.
- One failure with several harms has one line for each hazardous situation and harm.
- Sterility and biocompatibility hazards are in the Hazard List like any other. External reports are attached as evidence.
- Lines are marked **safety** or **quality only**. Quality-only lines don't enter the residual risk evaluation, and the marking needs a rationale.
- Safety lines name the related hazard. This drives the hazard coverage check.

## Evaluation

- Acceptability uses **severity and probability of harm** under a released Risk Plan.
- Probability of harm has two parts: the probability of the hazardous situation, and the probability that it leads to harm. The Risk Plan defines how they combine.
- The result is acceptable or not acceptable.
- Severity, occurrence, detection and RPN values from imported FMEAs are read-only history, kept with the record's source. They are not reused as ratings and never determine safety acceptability. An approved Rating Mapping can explain them (RSK-9). See [ADR-019](../adr/ADR-019-old-fmea-ratings.md).
- Each evaluation pins its Risk Plan revision. New criteria make existing evaluations suspect.
- An acceptable rating is not enough to stop. Each safety line records why further risk reduction is not appropriate. *This reflects our reading of the MDR and needs regulatory confirmation (OD-9).*
- A line whose residual risk is not acceptable needs a benefit-risk justification before release.
- A lower residual risk needs at least one linked control.

## Controls

Each control needs two separate human conclusions:

1. **Implemented:** the design output, process or information exists as intended.
2. **Effective:** it reduces the risk as claimed.

One test may support both, but passing a design input's verification does not establish either automatically. Each control is also assessed for new hazards it introduces.

Each conclusion links to its control and its evidence. If either changes, the conclusion becomes suspect.

## Overall residual risk

It is evaluated separately from individual lines. The system shows inputs and missing items, but never calculates the conclusion.

A product has one evaluation. It is linked to every current hazard, safety line and conclusion, so a later change to one of them must be checked against it. A new hazard or safety line needs an updated evaluation (RSK-8). See [ADR-017](../adr/ADR-017-tests-evidence-and-reviews.md).
