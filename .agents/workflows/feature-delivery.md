# Workflow: Feature Delivery

## 1. Ground

- Read `AGENTS.md` and relevant `.agents/` rules.
- Read the relevant research/spec files.
- List verified facts and unresolved gaps.

## 2. Specify

Before editing code, define:

- task goal;
- affected routes/components/modules;
- acceptance criteria;
- states and edge cases;
- explicit non-goals;
- research references.

Use `.agents/templates/task-spec.md` when the task is non-trivial.

## 3. Inspect

Read existing implementation and tests first. Reuse established patterns unless they conflict with the agent rules or product requirements.

## 4. Implement

Make the smallest coherent change that satisfies the acceptance criteria. Do not broaden scope mid-task without recording why.

## 5. Verify

Run the most relevant available checks:

- typecheck/build;
- unit/integration tests;
- route behavior;
- browser/UI checks;
- accessibility smoke;
- visual comparison for clone UI work.

## 6. Self-review

Check:

- verified source behavior preserved;
- no new unsupported assumptions;
- important states covered;
- no unrelated changes;
- no secrets/private data;
- tests prove the change.

## 7. Handoff

Use `.agents/templates/handoff.md`. Include remaining gaps instead of hiding them.
