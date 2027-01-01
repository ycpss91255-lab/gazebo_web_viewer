# Independent verification

These verdicts record the commits tested in each round. Each round file includes its retained Gazebo Web Viewer evidence. Unavailable scratch artifacts are marked as not retained.

| Round | Verifier | Date | Items | Verdict summary | Verdict |
| --- | --- | --- | --- | --- | --- |
| Initial parity | Claude | 2026-12-08 | Viewer parity and live pendulum | Live scene passed. Release, example CI, timeout coverage and docs had gaps. | [Verdict](parity_claude.md) |
| Initial parity | Codex | 2026-12-08 | Viewer runtime, browser gates and release | Runtime and real browser motion passed. The pinned release was unavailable. | [Verdict](parity_codex.md) |
| R3 parity | Codex | 2026-12-08 | Architecture, timeout, embedded example, coverage and video | Architecture, timeout and embedded example fixed. Coverage, README checks, PR attachment and release remained open. | [Verdict](reverify_parity_codex.md) |
| R4 parity | Claude | 2026-12-08 | gwv-1 through gwv-3 and viewer regression | All three viewer fixes verified. Unbraced env references and the missing root license were recorded. | [Verdict](reverify_r4_parity_claude.md) |
| R5 sim | Codex | 2026-12-08 | Root Apache-2.0 license and sidecar HTTP | Root license verified. Sidecar served HTML. | [Verdict](reverify_r5_sim_codex.md) |
| Parity addendum | Source review | 2027-01-01 | OWV 278038b and Gazebo 58219fc | 15 findings and three corrections to earlier records. The container-name token remains pending. | [Addendum](parity_addendum_2027-01.md) |
