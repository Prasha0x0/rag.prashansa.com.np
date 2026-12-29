import os
from threading import Lock
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from .search import REFUSAL


class State(TypedDict, total=False):
    question: str
    result: dict
    vector: list[float]
    route: str
    history: list[dict]
    evidence: str
    answer: str


def chat_model():
    from langchain_google_genai import ChatGoogleGenerativeAI

    if not os.getenv("GEMINI_API_KEY"):
        raise ValueError("Set GEMINI_API_KEY to request a generated answer")
    return ChatGoogleGenerativeAI(
        model=os.getenv("AGENT_MODEL") or "gemini-3.5-flash-lite",
        google_api_key=os.environ["GEMINI_API_KEY"],
        temperature=0,
    )


def build_graph(index, model=None):
    from langchain_core.tools import tool

    @tool
    def search_nepal(vector: list[float]) -> dict:
        """Retrieve the three closest checked facts for the embedded question."""
        return index.rank(vector)

    def router(state):
        vector = index.encode(state["question"])
        scores = index.vectors @ vector
        route = "nepal" if float(scores.max()) >= index.threshold else "out_of_scope"
        return {"route": route, "vector": vector.tolist()}

    def search(state):
        result = search_nepal.invoke({"vector": state["vector"]})
        evidence = "\n".join(f"[{hit['id']}] {hit['answer']}" for hit in result["hits"])
        return {"result": result, "evidence": evidence}

    def refuse(state):
        return {"result": index.rank(state["vector"]), "answer": REFUSAL}

    def answer(state):
        previous = [
            (role, turn[key])
            for turn in state.get("history", [])[-5:]
            for role, key in (("human", "question"), ("ai", "answer"))
        ]
        reply = (model or chat_model()).invoke(
            [
                (
                    "system",
                    (
                        "Answer only from the supplied passages. Cite fact IDs in square brackets. "
                        "If the passages do not answer the question, say so."
                    ),
                ),
                *previous,
                ("human", state["evidence"] + "\nQuestion: " + state["question"]),
            ]
        )
        return {"answer": reply.text}

    graph = StateGraph(State)
    graph.add_node("router", router)
    graph.add_node("nepal", search)
    graph.add_node("answer", answer)
    graph.add_node("out_of_scope", refuse)
    graph.add_edge(START, "router")
    graph.add_conditional_edges(
        "router", lambda state: state["route"], {"nepal": "nepal", "out_of_scope": "out_of_scope"}
    )
    graph.add_edge("nepal", "answer")
    graph.add_edge("answer", END)
    graph.add_edge("out_of_scope", END)
    return graph.compile()


class History:
    def __init__(self, uri=None):
        self.collection = None
        self.memory = {}
        self.lock = Lock()
        if uri:
            from pymongo import MongoClient

            self.collection = MongoClient(uri)["ask_nepal"]["conversations"]

    def append(self, thread, question, answer):
        turn = {"question": question, "answer": answer}
        if self.collection is not None:
            self.collection.update_one({"_id": thread}, {"$push": {"turns": turn}}, upsert=True)
        else:
            with self.lock:
                self.memory.setdefault(thread, []).append(turn)

    def turns(self, thread):
        if self.collection is not None:
            return (self.collection.find_one({"_id": thread}) or {}).get("turns", [])
        with self.lock:
            return list(self.memory.get(thread, []))
