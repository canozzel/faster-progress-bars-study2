# Participant documents (version 0.4, 23 November 2026 — IN PERSON)

Updated after the supervisor's feedback on v0.3 (online participation not allowed; data only on
Queen Mary storage or the researchers' laptop; supervisor has access to de-identified data; English
requirement and the "genuine participant" paragraph removed; QM REC reference section removed).
v0.3 (online) files are kept in `archive_v0.3/`.

| File | What it is |
|---|---|
| `Study2_Participant_Information_Sheet_v0.4.docx` | PIS on the QM REC template |
| `Study2_Consent_Form_v0.4.docx` | Paper consent form on the QM REC template (initials + signatures) |
| `Study2_Debrief_v0.4.docx` | Paper debrief (code written in by hand); the same text is shown on screen |
| `Study2_Recruitment_Message_v0.4.docx` | Short invitation with the same study title |

**One source.** `content.py` holds the text. `build_docs.py` writes the Word files on top of the
teacher's templates; `to_materials.py` writes the debrief (shown on screen) and a record of the PIS
and consent statements into `src/config/materials.json`.

```bash
python3 -I build_docs.py "<folder with PIS-template---April-26.docx and Consent-Form-template-July-26.docx>" .
python3 -I to_materials.py ../../src/config/materials.json
```

**Assumptions to confirm** (written into v0.4):

* Sessions in a quiet room on the Mile End campus; one researcher stays nearby but does not watch answers.
* Withdrawal within 7 days after the session (replaces the fixed 7 December date).
* Consent forms kept in a locked place or scanned into a separate OneDrive folder, not linked to codes.

When approved: set `VERSION = "1.0"` in `content.py`, rebuild, set `status` to `FINAL` in
`materials.json` (this unlocks pilot/main sessions in the app).
