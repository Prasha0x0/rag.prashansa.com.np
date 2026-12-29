// Static, build-time subset. Free questions load the full vector index on demand.
import lab from "../data/lab.json";
export function GET() {
  const questions = lab.questions.map(
    ({ id, group, question, point, hits, fact_ids }) => ({
      id,
      group,
      question,
      point,
      hits,
      fact_ids,
    }),
  );
  return new Response(JSON.stringify({ questions, threshold: lab.threshold }), {
    headers: { "Content-Type": "application/json" },
  });
}
