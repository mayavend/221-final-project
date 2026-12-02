CREATE TABLE ai_question_budget (
  day TEXT PRIMARY KEY NOT NULL,
  used INTEGER NOT NULL CHECK (used > 0)
);
