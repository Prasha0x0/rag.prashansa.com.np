# Questions and facts

The questions were written for this project. They are released under the MIT licence in this repository. The question set is dated 2026-12-29. Its SHA-256 and split sizes are recorded in [the question manifest](../results/question_set.json).

Each line of `questions.jsonl` contains an ID, a question, a group, a split and an array of acceptable fact IDs. The IDs refer to the original collection, starting at one. An empty array means that the collection lacks an answer. In that group, `near` asks about a detail missing from a Nepal fact and `other` asks about another subject. I sampled half of each group for development using seed 7, in file order, splitting the two kinds of unanswerable questions separately.

Every record was compared with dated web sources, in four batches. A separate second pass opened the sources of 125 records again: all corrections, the dropped one and 40 confirmed ones. No historian, official or native speaker of Nepali has reviewed the facts or the questions yet. [Review scope](../results/source_review.json) · [Second pass by record ID](../results/facts_audit.json)

The four batches are in `parts/`. Each row records its review status, sources, date and earlier wording. The join preserves the original IDs and nullable places. Only confirmed and corrected answers enter the index. The refresh records SHA-256 for the joined facts, the questions and the audit in `results/inputs.json`. The audited compilation, including the project’s arrangement and rewritten answers, is released under the [MIT licence](../LICENSE). Earlier answer text is preserved for comparison. Linked publications retain their own terms.

After corrections or removals, read each gold label and each near-miss question against the checked answer. A question can have several correct IDs. Replace questions whose intended answer was dropped, keeping the group and split sizes. A reference to a dropped ID stops the refresh. A change of meaning needs a reader's check.

The question labels were reconciled with the audited answers. The original question IDs, groups and splits were kept. The audit dropped fact 17 because the collection could not support a single highest-lake claim. The English test item now asks which lake is in Manang and accepts fact 16. The highest-lake question remains in the test set as a Nepal question without a supported answer.

| Question | Previous accepted IDs | Audited accepted IDs |
| --- | --- | --- |
| reworded-002 | 2, 27 | 2 |
| reworded-017 | 17 | 16 |
| reworded-031 | 28, 31 | 31, 32 |
| reworded-049 | 49, 73 | 49, 68, 73 |
| reworded-092 | 93 | 76, 93 |
| nepali-021 | 141 | 141, 142 |
| nepali-026 | 146, 147 | 147 |
| nepali-035 | 156 | 75, 156 |
| reworded-027 | 27 | 27, 28 |
| reworded-040 | 28, 40 | 28, 40, 67 |
| reworded-065 | 65 | 65, 194 |
| reworded-076 | 76 | 76, 93 |

The river question now asks which river the Nepal Tourism Board designates as the longest. Its citation does not establish a comparison of distances within Nepal alone. Accepted IDs record the passages identified during labelling. A later reader may identify another valid passage.
