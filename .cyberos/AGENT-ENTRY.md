# CyberOS agent entry

This repository runs CyberOS. Any coding agent operating here follows these rules:

1. Work = tasks. Read `.cyberos/cuo/ship-tasks.md` and drive
   the next eligible task in `docs/tasks/BACKLOG.md` (one backlog for both
   `class: product` and `class: improvement`; frontmatter `status` is the truth).
2. HITL is required: halt at review acceptance (`reviewing -> ready_to_test`) and at
   final acceptance (`testing -> done`) for a recorded human verdict. Never set
   `done` yourself. Doctrine: `.cyberos/cuo/EXECUTION-DISCIPLINE.md`; lifecycle:
   `.cyberos/cuo/STATUS-REFERENCE.md`.
3. Machine gates: `bash .cyberos/cuo/gates/run-gates.sh` (reads `.cyberos/gates.env`).
   Green is necessary, never sufficient.
4. Memory: record decisions, audits, and plans into the BRAIN at
   `.cyberos/memory/store/` per the protocol in `.cyberos/memory/AGENTS.md`.
5. Never push, deploy, merge, or delete without an explicit operator instruction.
6. Status + traceability: open `docs/status/index.html` (status-hub@3 tabless canvas).
   Every commit cites a canonical `TASK-*` id (advisory locally; CI may hard-fail).
