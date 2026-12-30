![Three gold lamps tethered to the relief of Nepal](figures/poster.webp)

# Ask Nepal

[Live site](https://rag.prashansa.com.np) · [WIA](https://wia.prashansa.com.np) · [Portfolio](https://prashansa.com.np)

The benchmark uses 260 questions to test whether search can find an answer about Nepal. It includes 60 questions the collection cannot answer. An answer can be wrong even when the nearest passage sounds relevant. The question counts and split are in [the benchmark manifest](results/question_set.json).

<!-- retrieval-start -->
On 60 held-out English paraphrases, the small model ranked an accepted fact first 85% of the time (95% bootstrap interval 75% to 93%). It refused 17 of 30 unanswered questions and refused 12 answerable questions across all languages. [Measured results](results/retrieval.json)
<!-- retrieval-end -->

## Search

From a checkout containing the audited release data, run the following commands. The first free-text search downloads the pinned small encoder and checks its files. Later searches use the local copy.

```sh
git clone https://github.com/Prasha0x0/rag.prashansa.com.np.git
cd rag.prashansa.com.np
uv run --locked ask-nepal "Which city is the capital of Nepal?"
```

The command prints three passages, their cosine scores and source links. A cosine score compares the direction of two vectors. Below the cutoff chosen on the development set, the router says “I found no fact that is close enough.”

For a generated answer, set `GEMINI_API_KEY` and add `--answer`. The graph checks the retrieval score before using Gemini. Set `AGENT_MODEL` to change the model. The default is `gemini-3.5-flash-lite`. [Google model catalogue](https://ai.google.dev/gemini-api/docs/models)

Start the local API with `uv run uvicorn ask_nepal.api:create_app --factory`. Send a JSON object containing `question` to `POST /search` or `POST /chat`. Chat accepts an optional `thread_id` and an `answer` flag for generation. `GET /health` reports readiness. Chat history stays in process by default. For persistent history run `uv sync --extra mongo` and set `MONGODB_URI`. For a Pinecone mirror run `uv sync --extra pinecone`, set the two Pinecone settings and run `uv run --extra pinecone python -m ask_nepal.pinecone` against an existing cosine index with the small model's dimension.

## Reproduce the measurements

1. Place the four reviewed batches in `data/parts/` and the completed audit at `results/facts_audit.json`. The audit's `counts` object gives totals for confirmed, corrected and dropped facts. Inspect the multilingual labels against the final answers. `uv run ask-nepal-join` can check and join the batches on its own.
2. Run `uv run --locked ask-nepal-refresh`. It joins the batches, checks the labels, loads both models and exports the reports. The large comparison uses the full-precision ONNX model and downloads its external weights. Run the refresh again and use `git diff --exit-code -- results site/src/data figures` against the first saved run to check reproducibility.
3. Run `uv run --locked pytest -q`. The release check compares the exported site data byte for byte with the reports and verifies the input digests.

I use the quantised ONNX version of multilingual E5 small for local and browser search. I prepend `passage: ` to the question and answer together, and `query: ` to each search. I use the same WebAssembly runtime for the small encoder in Python and the browser. The Python environment includes its own Node executable. I average token vectors over the attention mask and normalise the result. BM25 compares words using term frequency and document length. The split holds out questions. Some accepted facts appear in both sets, and some test questions in different languages ask about the same fact. The question manifest lists the shared IDs. Equal scores keep fact ID order. [Small model and licence](https://huggingface.co/intfloat/multilingual-e5-small) · [Quantised weights](https://huggingface.co/Xenova/multilingual-e5-small) · [Large model and licence](https://huggingface.co/intfloat/multilingual-e5-large)

For each method I choose the cutoff that maximises balanced accuracy on development questions with and without answers. Ties take the higher cutoff. On held-out questions I measure whether a correct fact appears first or within the first three. Mean reciprocal rank averages one divided by the rank of the first correct fact. Each interval resamples questions within its test group. I count mistaken refusals separately from ranking errors.

## Data for the film and lab

The refresh writes `results/retrieval.json` and `results/errors.csv`. Each error records the question, the accepted IDs, the best correct rank and what came first. `film.json` contains three accepted test questions, their neighbours and their original cosine distances. For filming, I choose questions the small model answers correctly above its cutoff. I use a distinct winning fact ID for each take. Within each language, I prefer a winner with a recorded place, then three distinct longitudes, then the widest east-to-west spread. Each fact has its topic, place if known, answer, sources and projected point. I fit principal component analysis to the centred passage vectors, then apply the same transformation to questions. The three-dimensional view loses distances. The lifted lamps stay tethered to their sourced places or to the topic register. Fact 14 in the Karnali take is anchored to the topic register. In the lab you can drag them between geography and meaning or type your own Nepali question. The geographic comparison uses great-circle distances between the recorded locations. [Geographic distances](results/place_distances.json) · [Silent film loop](figures/loop.mp4)

`lab.json` contains the normalised passage and question vectors, threshold, projection basis, source metadata, BM25 results and prepared rankings. The full fact table, audit and labelled corrections are separate files. The refresh writes their site copies together. The browser asset manifest records revisions, checksums and sizes for the pinned model assets and ONNX runtime files. The separate tokenizer library is pinned in the npm lockfile. [Encoder manifest](results/encoder.json)

The browser parity check runs five passages and five questions through WebAssembly. Install the exact packages with `npm ci --prefix tests/browser`. Install Chromium with `tests/browser/node_modules/.bin/playwright install chromium`. Point `ASK_NEPAL_CACHE` at the encoder cache and run `node tests/browser/parity.mjs` from the repository root.

## Limits and reuse

The questions were written for this project. They do not represent questions from visitors. No historian, official or native speaker of Nepali has reviewed the facts or the questions yet. The language groups ask about different facts. Differences in scores can reflect the topics and question types as well as the language or script. A change to a fact can change which questions it answers. A source date matters when reading a result about population, public offices or travel rules.

[Explore the notebook in Colab](https://colab.research.google.com/github/Prasha0x0/rag.prashansa.com.np/blob/main/notebooks/rag.ipynb) · [Data notes](data/README.md) · [MIT licence](LICENSE) · [Citation](CITATION.cff)
