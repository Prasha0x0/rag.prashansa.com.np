import os
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, field_validator

from .graph import History, build_graph
from .search import REFUSAL, Index


class Query(BaseModel):
    question: str = Field(max_length=4096)

    @field_validator("question")
    @classmethod
    def nonempty(cls, value):
        if not value.strip():
            raise ValueError("Enter a question")
        return value.strip()


class Chat(Query):
    thread_id: str = Field(default_factory=lambda: uuid4().hex, min_length=1, max_length=128)
    answer: bool = False


def create_app(index=None, model=None, history=None):
    @asynccontextmanager
    async def lifespan(app):
        app.state.index = index or Index.load()
        app.state.graph = build_graph(app.state.index, model)
        app.state.history = history or History(os.getenv("MONGODB_URI"))
        yield

    app = FastAPI(lifespan=lifespan)

    @app.get("/health")
    def health():
        return {"status": "ok"}

    @app.post("/search")
    def search(query: Query):
        return app.state.index.search(query.question)

    @app.post("/chat")
    def chat(query: Chat):
        if query.answer:
            try:
                state = app.state.graph.invoke(
                    {
                        "question": query.question,
                        "history": app.state.history.turns(query.thread_id),
                    }
                )
            except ValueError as exc:
                raise HTTPException(400, str(exc)) from exc
            result = dict(state["result"], answer=state["answer"])
        else:
            result = search(query)
            result["answer"] = (
                result["hits"][0]["answer"] if result["route"] == "nepal" else REFUSAL
            )
        app.state.history.append(query.thread_id, query.question, result["answer"])
        return dict(result, thread_id=query.thread_id)

    return app
