import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import content as C
path = sys.argv[1]
m = json.load(open(path, encoding='utf8'))

def plain(t):
    t = re.sub(r"\*\*(.+?)\*\*", r"\1", t)
    t = re.sub(r"\[\[TBC: (.+?)\]\]", r"[TO BE COMPLETED BY RESEARCHERS: \1]", t)
    def link(mo):
        key, label = mo.group(1), mo.group(2)
        url = C.LINKS[key]
        return label if url.startswith("mailto:") or label == url else f"{label} ({url})"
    return re.sub(r"\{link:(\w+)\|(.+?)\}", link, t)

def lines(blocks):
    out = []
    for b in blocks:
        if b[0] == C.H: out.append("## " + plain(b[1]))
        elif b[0] == C.P: out.append(plain(b[1]))
        elif b[0] == C.UL: out.extend("- " + plain(i) for i in b[1])
    return out

m["materials_version"] = f"{C.VERSION} ({C.DATE_DOTS})"
if m.get("status") != "FINAL":  # keep the approval note once the materials are FINAL
  m["review_note"] = ("IN-PERSON version. Participant Information Sheet and consent statements are given on paper (Word documents version "
    f"{C.VERSION}, {C.DATE_LONG}); they are stored here only as a record. The debrief below is shown on screen and also handed out on paper. "
    "Generated from docs/participant-documents/content.py. NOT yet approved by the supervisor. After approval set status to FINAL "
    "and bump materials_version together with the Word documents. Pilot and main sessions stay locked until then.")
m["participant_information"] = lines(C.PIS)
m["consent_statements"] = [f"{i}. {plain(s)}" for i, s in enumerate(C.CONSENT, 1)]
m["debrief"] = lines(C.DEBRIEF[4:])
m["completion_message"] = "The session is complete. Thank you for taking part. Please let the researcher know that you have finished."
m["stopped_message"] = "You have stopped the study. Thank you for your time. Please let the researcher know, and tell them whether you would like the answers you have given so far to be deleted."
m["stop_confirm"] = "Do you want to stop the study now? You can tell the researcher afterwards whether your answers so far should be kept or deleted."
m["ineligible_message"] = "The study cannot continue on this screen. Please let the researcher know."
m["ineligible_code_note"] = "Participant code: {participant_id}."
m["save_status"]["rejected"] = "Some data could not be saved. Please let the researcher know."
m["labels"]["lab_back"] = "Researcher: return to the start screen"
m["print_copy"] = "Print or save a copy of this information"  # used only by the old remote consent screen
json.dump(m, open(path, "w", encoding="utf8"), ensure_ascii=False, indent=2)
open(path, "a").write("\n")
print("placeholders:", json.dumps(m, ensure_ascii=False).count("[TO BE COMPLETED"))
