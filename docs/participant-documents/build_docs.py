"""Builds the participant documents on top of the QMUL templates (logo, header/footer and styles kept).

usage: python3 -I build_docs.py <templates_dir> <out_dir>
"""
import html, os, re, shutil, sys, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import content as C  # noqa: E402

TPL_DIR, OUT_DIR = sys.argv[1], sys.argv[2]
PIS_TPL = os.path.join(TPL_DIR, "PIS-template---April-26.docx")
CF_TPL = os.path.join(TPL_DIR, "Consent-Form-template-July-26.docx")

FONT = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>'
SPACING = '<w:spacing w:after="120" w:line="480" w:lineRule="auto"/>'

TOKEN = re.compile(r"(\*\*.+?\*\*|\[\[TBC: .+?\]\]|\{link:\w+\|.+?\})")


def esc(t):
    return html.escape(t, quote=False)


def run(text, bold=False, highlight=False, link=False, size=None):
    rpr = FONT + ("<w:b/>" if bold else "")
    if link:
        rpr += '<w:color w:val="0563C1"/><w:u w:val="single"/>'
    if highlight:
        rpr += '<w:highlight w:val="yellow"/>'
    if size:
        rpr += f'<w:sz w:val="{size}"/><w:szCs w:val="{size}"/>'
    return f'<w:r><w:rPr>{rpr}</w:rPr><w:t xml:space="preserve">{esc(text)}</w:t></w:r>'


class Doc:
    def __init__(self):
        self.rels = {}  # url -> rId

    def rid(self, url):
        if url not in self.rels:
            self.rels[url] = f"rIdC{len(self.rels) + 1}"
        return self.rels[url]

    def inline(self, text, bold=False, size=None):
        out = []
        for part in TOKEN.split(text):
            if not part:
                continue
            if part.startswith("**"):
                out.append(self.inline(part[2:-2], bold=True, size=size))
            elif part.startswith("[[TBC: "):
                out.append(run("[TO BE CONFIRMED: " + part[7:-2] + "]", bold=bold, highlight=True, size=size))
            elif part.startswith("{link:"):
                key, label = part[6:-1].split("|", 1)
                rid = self.rid(C.LINKS[key])
                out.append(f'<w:hyperlink r:id="{rid}" w:history="1">{run(label, bold=bold, link=True, size=size)}</w:hyperlink>')
            else:
                out.append(run(part, bold=bold, size=size))
        return "".join(out)

    def para(self, text, bold=False, num_id=None, keep_next=False, size=None):
        ppr = SPACING
        if num_id:
            ppr = f'<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="{num_id}"/></w:numPr>' + ppr + '<w:ind w:left="720" w:hanging="360"/>'
        if keep_next:
            ppr += "<w:keepNext/>"
        return f"<w:p><w:pPr>{ppr}</w:pPr>{self.inline(text, bold=bold, size=size)}</w:p>"

    def blocks(self, blocks, num_id):
        out = []
        for b in blocks:
            if b[0] == C.H:
                out.append('<w:p><w:pPr><w:spacing w:after="0" w:line="480" w:lineRule="auto"/></w:pPr></w:p>')
                out.append(self.para(b[1], bold=True, keep_next=True))
            elif b[0] == C.P:
                out.append(self.para(b[1]))
            elif b[0] == C.UL:
                out.extend(self.para(i, num_id=num_id) for i in b[1])
            elif b[0] == C.GAP:
                out.append('<w:p><w:pPr><w:spacing w:after="0" w:line="480" w:lineRule="auto"/></w:pPr></w:p>')
        return "".join(out)


def body_parts(xml):
    start = xml.index("<w:body>") + len("<w:body>")
    sect = xml.rindex("<w:sectPr")
    elems = [m.group(0) for m in re.finditer(r"<w:(p|tbl)[ >].*?</w:\1>", xml[start:sect], flags=re.S)]
    return xml[:start], elems, xml[sect:]


def black(p):
    # template guidance lines are blue; final participant documents must be black
    return re.sub(r'<w:color w:val="(0070C0|2E74B5)"[^>]*/>', "", p)


def finish(tpl_path, out_path, body_xml, header_text, footer_text, doc, title):
    tmp = out_path + ".d"
    shutil.rmtree(tmp, ignore_errors=True)
    with zipfile.ZipFile(tpl_path) as z:
        z.extractall(tmp)
    for root, _dirs, files in os.walk(tmp):  # untrusted archive: drop symlinks
        for f in files:
            if os.path.islink(os.path.join(root, f)):
                os.remove(os.path.join(root, f))
    dpath = os.path.join(tmp, "word", "document.xml")
    xml = open(dpath, encoding="utf8").read()
    head, _elems, tail = body_parts(xml)
    open(dpath, "w", encoding="utf8").write(head + body_xml + tail)

    # header: version + date in the first cell (template: "insert version number and date into the header")
    hpath = os.path.join(tmp, "word", "header1.xml")
    hx = open(hpath, encoding="utf8").read()
    hx = hx.replace('<w:pPr><w:pStyle w:val="Header"/><w:ind w:left="-115"/></w:pPr></w:p>',
                    f'<w:pPr><w:pStyle w:val="Header"/><w:ind w:left="-115"/></w:pPr>{run(header_text, size=20)}</w:p>', 1)
    open(hpath, "w", encoding="utf8").write(hx)
    if footer_text:
        fpath = os.path.join(tmp, "word", "footer1.xml")
        fx = open(fpath, encoding="utf8").read()
        fx = re.sub(r"(<w:t>)QM REC [^<]*(</w:t>)", lambda m: m.group(1) + esc(footer_text) + m.group(2), fx)
        open(fpath, "w", encoding="utf8").write(fx)

    rpath = os.path.join(tmp, "word", "_rels", "document.xml.rels")
    rx = open(rpath, encoding="utf8").read()
    new = "".join(f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="{html.escape(url)}" TargetMode="External"/>' for url, rid in doc.rels.items())
    open(rpath, "w", encoding="utf8").write(rx.replace("</Relationships>", new + "</Relationships>"))

    cpath = os.path.join(tmp, "docProps", "core.xml")
    if os.path.exists(cpath):
        cx = open(cpath, encoding="utf8").read()
        cx = re.sub(r"<dc:creator>[^<]*</dc:creator>", f"<dc:creator>{esc(C.CAN)}; {esc(C.HEER)}</dc:creator>", cx)
        cx = re.sub(r"<cp:lastModifiedBy>[^<]*</cp:lastModifiedBy>", f"<cp:lastModifiedBy>{esc(C.CAN)}</cp:lastModifiedBy>", cx)
        cx = re.sub(r"<dc:title>[^<]*</dc:title>|<dc:title/>", "", cx)
        cx = cx.replace("</cp:coreProperties>", f"<dc:title>{esc(title)}</dc:title></cp:coreProperties>")
        open(cpath, "w", encoding="utf8").write(cx)

    if os.path.exists(out_path):
        os.remove(out_path)
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as z:
        ct = os.path.join(tmp, "[Content_Types].xml")
        z.write(ct, "[Content_Types].xml")
        for root, _dirs, files in os.walk(tmp):
            for f in sorted(files):
                full = os.path.join(root, f)
                arc = os.path.relpath(full, tmp)
                if arc != "[Content_Types].xml":
                    z.write(full, arc)
    shutil.rmtree(tmp)


HEADER = f"Date: {C.DATE_SLASH}   Version: {C.VERSION}"


def build_pis_like(blocks, title_text, out_name, footer, keep_dds_line, doc_title):
    xml = zipfile.ZipFile(PIS_TPL).read("word/document.xml").decode("utf8")
    _h, el, _t = body_parts(xml)
    d = Doc()
    top = [el[0], el[1]]
    top.append(el[2].replace("Participant </w:t>", f"{esc(title_text)}</w:t>") if title_text != "Participant Information Sheet" else el[2])
    if title_text != "Participant Information Sheet":
        # replace the split title runs with one run
        top[2] = re.sub(r"(<w:r[ >].*</w:r>)", lambda m: run(title_text, size=32), el[2], count=1, flags=re.S)
    if keep_dds_line:
        top.append(black(el[3]))
    body = "".join(top) + d.blocks(blocks, num_id="3")
    finish(PIS_TPL, os.path.join(OUT_DIR, out_name), body, HEADER, footer, d, doc_title)


def build_consent():
    xml = zipfile.ZipFile(CF_TPL).read("word/document.xml").decode("utf8")
    _h, el, _t = body_parts(xml)
    d = Doc()
    top = "".join(el[0:6]) + el[6] + el[7] + black(el[8]) + el[9]
    tbl = el[40]
    pre = tbl[: tbl.index("<w:tr")]
    rows = re.findall(r"<w:tr[ >].*?</w:tr>", tbl, flags=re.S)
    header_row = rows[0]  # "Statement | Please initial box" (paper form, signed in person)

    def cell(w, inner):
        return f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/></w:tcPr>{inner}</w:tc>'

    body_rows = []
    for i, s in enumerate(C.CONSENT, 1):
        body_rows.append("<w:tr><w:trPr><w:cantSplit/></w:trPr>" + cell(8359, d.para(f"{i}. {s}")) + cell(980, "<w:p/>") + "</w:tr>")
    table = pre + header_row + "".join(body_rows) + "</w:tbl>"
    # template signature block: participant name/date/signature and person taking consent
    signatures = "".join(el[45:53])
    body = (top + d.blocks(C.CF_HEAD, num_id="4") + "<w:p/>" + table + "<w:p/>" + d.blocks(C.CF_TAIL, num_id="4")
            + signatures + d.para(C.CF_INVESTIGATOR) + d.blocks(C.CF_CONTACTS, num_id="4"))
    finish(CF_TPL, os.path.join(OUT_DIR, f"Study2_Consent_Form_v{C.VERSION}.docx"), body, HEADER, None, d, "Consent Form – " + C.TITLE)


os.makedirs(OUT_DIR, exist_ok=True)
V = C.VERSION
build_pis_like(C.PIS, "Participant Information Sheet", f"Study2_Participant_Information_Sheet_v{V}.docx", None, True, "Participant Information Sheet – " + C.TITLE)
build_consent()
# paper debrief: the researcher writes the code by hand
debrief_doc = [(b[0], [x.replace("{participant_id}", "______________ (written by the researcher)") for x in b[1]]) if b[0] == C.UL else b for b in C.DEBRIEF]
build_pis_like(debrief_doc, "Participant Debrief", f"Study2_Debrief_v{V}.docx", f"Participant Debrief – {C.TITLE} – Version {V}", False, "Participant Debrief – " + C.TITLE)
build_pis_like(C.ADVERT, "Invitation to take part in a study", f"Study2_Recruitment_Message_v{V}.docx", f"Recruitment message – {C.TITLE} – Version {V}", False, "Recruitment message – " + C.TITLE)
print("built:", sorted(os.listdir(OUT_DIR)))
