# Single source for the participant documents (Word files) and the app texts (materials.json).
# Version 0.4: IN-PERSON study (supervisor's feedback, 23 Nov 2026). Data stay on the researchers'
# laptop and Queen Mary OneDrive; paper consent with signature.
# Markup inside strings:  **bold**   [[TBC: ...]] = decision still open (yellow in Word,
# "[TO BE COMPLETED BY RESEARCHERS: ...]" in the app)   {link:KEY|text} = hyperlink.

VERSION = "0.4"
DATE_LONG = "23 November 2026"
DATE_DOTS = "23.11.2026"
DATE_SLASH = "23/11/2026"
TITLE = "Perceptions of progress bars in an experiment"

CAN = "Can Özel"
HEER = "Heer Rajesh Mehta"
SUP = "Charalampos Saitis"
LINKS = {
    "privacy": "https://www.qmul.ac.uk/governance-and-legal-services/media/arcs/policyzone/Privacy-Notice-for-Research-Participants.pdf",
    "dpo": "mailto:data-protection@qmul.ac.uk",
    "ethics": "mailto:research-ethics@qmul.ac.uk",
    "can": "mailto:c.ozel@se26.qmul.ac.uk",
    "heer": "mailto:h.mehta@se26.qmul.ac.uk",
    "sup": "mailto:c.saitis@qmul.ac.uk",
}
E_CAN = "{link:can|c.ozel@se26.qmul.ac.uk}"
E_HEER = "{link:heer|h.mehta@se26.qmul.ac.uk}"
E_SUP = "{link:sup|c.saitis@qmul.ac.uk}"
E_ETHICS = "{link:ethics|research-ethics@qmul.ac.uk}"
E_DPO = "{link:dpo|data-protection@qmul.ac.uk}"

LOCATION = "a quiet room at Queen Mary University of London (Mile End campus)"
WITHDRAW = "within 7 days after your session"

H, P, UL, GAP = "h", "p", "ul", "gap"

# ------------------------------------------------------------------ Participant Information Sheet
PIS = [
    (H, "Study title"),
    (P, TITLE),
    (H, "Version number and date"),
    (P, f"Version {VERSION}: {DATE_DOTS}"),
    (H, "Researcher’s name"),
    (UL, [f"Student researchers: {CAN} and {HEER}",
          f"Educational supervisor: {SUP}"]),

    (H, "Invitation paragraph"),
    (UL, ["You are being invited to participate in a research study. It is a student project at Queen Mary University of London.",
          "Before you decide whether you wish to participate in this study, it is important for you to understand why the research is being done and what it will involve.",
          "Please take time to read the following information carefully and discuss it with others if you wish.",
          "Ask us questions if there is anything that is not clear or if you would like more information. You can ask us before or during the session, or email us (our addresses are at the end of this sheet).",
          "Taking part is entirely voluntary. You do not need to give a reason if you decide not to take part, and your rights will not be affected."]),

    (H, "What is the purpose of the study and what would taking part involve?"),
    (P, "We are studying how people judge the speed of progress bars on a computer screen. A progress bar is the bar a computer shows while it is busy, for example during a download. This study is reproducing a published experiment as part of our Research Methods module."),
    (P, "Some details of what we are comparing will be explained at the end of the session. This is because knowing them in advance could change your judgements."),
    (P, f"Taking part involves **one session in person** in {LOCATION}. It takes **about 15 minutes**. There is no follow-up."),
    (P, "The session has these steps:"),
    (UL, ["You read this information sheet, ask any questions, and sign a consent form if you agree to take part.",
          "You sit at our laptop. We have already set it up, so you do not need to adjust anything.",
          "You read the instructions on the screen and do 2 practice trials.",
          "You do 49 main trials. In each trial you watch two progress bars, one after the other. Then you click whether the first bar or the second bar seemed faster, or whether they seemed equally fast. You can replay a pair before answering.",
          "At the end, you read a short explanation of the study on the screen and receive a paper copy of it."]),
    (P, "One of the researchers will stay nearby during the session in case you have questions, but will not watch your answers. You need to choose an answer to move on to the next trial. If you do not want to answer, you can stop at any time."),

    (H, "Why am I being invited?"),
    (P, "We are inviting about 20 adults to take part. You are being invited to participate in this research study because you:"),
    (UL, ["are aged 18 or over;",
          "have normal or corrected-to-normal vision (glasses or contact lenses are fine)."]),
    (P, "You should not take part in this study if you:"),
    (UL, ["have photosensitive epilepsy, or have had seizures, headaches or discomfort caused by flashing lights or moving striped patterns;",
          "have already taken part in this study."]),

    (H, "Do I have to take part?"),
    (UL, ["This participant information sheet has been written to help you decide if you would like to take part.",
          "It is up to you whether you wish to take part. You do not need to give a reason for not taking part.",
          "If you do decide to take part you will be free to withdraw at any time during your participation without needing to provide a reason, and with no penalties or detrimental effects. It will not affect your studies.",
          "To stop during the session, tell the researcher or click “Stop the study” on the screen.",
          f"You can ask us to delete your data **{WITHDRAW}**. See “What will happen if I want to withdraw from this study?” below."]),

    (H, "What are the possible benefits of taking part?"),
    (P, "There is no direct benefit to you. Your answers will help us learn whether the design of a progress bar changes how fast it seems, and help us practise reproducing a published experiment. This is not a test of your ability."),

    (H, "What are the possible disadvantages and risks of taking part?"),
    (UL, ["Watching many moving bars can be boring or tiring and may cause eye strain. The bars move smoothly and do not flash. There is no time limit for answering, so you can rest before you choose an answer. You can stop at any time if you feel uncomfortable.",
          "Some details are only explained at the end of the session (see above). We do not expect this to cause you any harm.",
          "There is a small risk that someone without permission could see the study data. To reduce this risk, your answers are labelled with a code instead of your name, your consent form is kept separately and is not linked to the code, and the data are kept only on a password-protected laptop and on Queen Mary’s secure storage."]),

    (H, "Expenses and payments"),
    (P, "Taking part is unpaid. There is no payment, reward or reimbursement of expenses."),

    (H, "What information about me will you be collecting?"),
    (UL, ["**On the consent form:** your name, your signature and the date. This form is only used to record your consent.",
          "**In the experiment:** your answer in each trial, how long you took to answer, and how many times you replayed a pair.",
          "**About the display:** the timing of each bar on the screen and any interruptions (for example if the window lost focus). This is information about our laptop, not about you."]),
    (P, "Your answers are labelled only with a participant code (for example P07) and a session number. We do not record your name with your answers, and we do not collect your email address, date of birth, photos, or audio or video recordings."),
    (P, "If you email us, we will see your email address and anything you write."),

    (H, "How will my data be stored and who will have access to it?"),
    (UL, ["Your answers will be stored in **pseudonymised** form. This means they are labelled with a code instead of your name. They are not completely anonymous, because the code links your answers together.",
          "The experiment runs on the researchers’ password-protected laptop. Your answers are not sent over the internet; they are saved only on that laptop. After each session day, we copy the coded data to Queen Mary’s secure OneDrive storage.",
          "Your signed consent form will be kept separately from your answers, in a locked place or as a scan in a separate folder on Queen Mary’s secure OneDrive. The consent form does not include your participant code, so your name cannot be linked to your answers.",
          f"The two student researchers, {CAN} and {HEER}, will have access to the coded data. Our supervisor, {SUP}, will also have access to the de-identified data as part of assessing our work."]),

    (H, "When and how will my data be destroyed?"),
    (UL, ["We will keep the coded data, the consent forms and emails about the study until the project has been marked and the assessment appeal period has ended. We will then permanently delete the files from the laptop and from Queen Mary’s OneDrive, and securely destroy any paper consent forms.",
          "Combined results (for example, percentages across all participants) in our presentation and coursework may be kept after the individual records are deleted. They cannot identify you."]),

    (H, "How will my data be used and shared?"),
    (UL, ["Your answers will be analysed for our Research Methods coursework. Results will only be reported as combined results in our presentation and assessed coursework. You will not be identifiable in them.",
          "Our supervisor will have access to the de-identified data to assess our work.",
          "Your data will not be made public, placed in an open-access database, shared with other researchers or used for other research. We will not contact you about other studies."]),

    (H, "Under what legal basis are you collecting this information?"),
    (UL, ["Queen Mary University of London processes personal data for research purposes in accordance with the lawful basis of ‘public task’.",
          "Please read {link:privacy|Queen Mary’s privacy notice for research participants} containing important information about your personal data and your rights in this respect.",
          f"If you have any questions relating to data protection, please contact Queen Mary’s Data Protection Officer, Queens’ Building, Mile End Road, London, E1 4NS or {E_DPO} or 020 7882 7596."]),

    (H, "What will happen if I want to withdraw from this study?"),
    (P, "You can withdraw from the study at any time without providing a reason."),
    (UL, ["During the session, tell the researcher or click “Stop the study”. You can then choose whether the answers you have given so far are kept or deleted straight away.",
          f"After the session, you can ask to see your data, or ask us to destroy it, **{WITHDRAW}**. Email {CAN} or {HEER} and give your participant code. We will permanently delete your answers and any copies we hold, and they will not be used in the project.",
          "After these 7 days you will not be able to request withdrawal of the information you have provided. This does not affect your legal data protection rights."]),
    (P, "Your participant code is written on the debrief sheet you receive at the end of the session. Please keep it. Without the code we may not be able to find your answers."),

    (H, "What should I do if I have concerns about this study?"),
    (UL, [f"If you have any concerns about the manner in which the study was conducted, in the first instance, please contact the researcher(s) responsible for the study: our supervisor, {SUP}, {E_SUP}.",
          f"If you have a complaint which you feel you cannot discuss with the researchers then you should contact the Research Ethics Facilitators by e-mail: {E_ETHICS}.",
          "When contacting the Research Ethics Facilitators, please provide details of the study title, description the study and QM REC reference number (where possible), the researcher(s) involved, and details of the complaint you wish to make."]),

    (H, "Who can I contact if I have any questions about this study?"),
    (P, f"{CAN} (student researcher), Queen Mary University of London: {E_CAN}"),
    (P, f"{HEER} (student researcher), Queen Mary University of London: {E_HEER}"),
    (P, f"{SUP} (supervisor), Queen Mary University of London: {E_SUP}"),
]

# ------------------------------------------------------------------ Consent statements (paper, initialled)
CONSENT = [
    f"I confirm that I have read the Participant Information Sheet dated {DATE_SLASH} version {VERSION} for the above study; or it has been read to me. I have had the opportunity to consider the information, ask questions and have had these answered satisfactorily.",
    "I understand that my participation is voluntary and that I am free to stop taking part in the study at any time during participation without giving any reason and without my rights being affected.",
    f"I understand that my data will be accessed by the research team (the student researchers {CAN} and {HEER}), and that the supervisor ({SUP}) will have access to the de-identified data as part of assessing the project.",
    "I understand that my data will be securely stored on the researchers’ password-protected laptop and on Queen Mary’s secure OneDrive storage, in accordance with the data protection guidelines of the Queen Mary University of London, until the project has been marked and the assessment appeal period has ended, in pseudonymised form.",
    "I understand that I can access the information I have provided and request destruction of that information at any time within 7 days after my session. I understand that after these 7 days I will not be able to request withdrawal of the information I have provided.",
    "I confirm that I am aged 18 or over, have normal or corrected-to-normal vision, and do not have photosensitive epilepsy.",
    "I understand that my answers, response times and replays, and the timing of the display, will be recorded as described in the Participant Information Sheet.",
    "I understand that some details about what is being compared will only be explained at the end of the session, so that they do not influence my judgements.",
    "I understand that the researchers will not identify me in any publications or other study outputs using personal information obtained from this study.",
    "I agree to take part in the above study.",
]

CF_HEAD = [
    (H, "Title of Research Study:"),
    (P, TITLE),
    (H, "Principal Investigator:"),
    (P, f"{SUP} (educational supervisor)"),
    (H, "Student Investigators:"),
    (P, f"{CAN} and {HEER}"),
    (GAP,),
    (P, "**Thank you for your interest in this research.**"),
    (P, "Should you wish to participate in the study, **please consider the following statements**."),
    (P, "Before signing the consent form, you should **initial all or any of the statements that you agree with**."),
    (P, "Your signature **confirms that you are willing to participate in this research**, however you are reminded that **you are free to withdraw your participation** at any time."),
]
CF_TAIL = [
    (P, "Participants should read **{link:privacy|Queen Mary’s privacy notice}** **for research participants** which contains **important information about your personal data and your rights** in this respect."),
    (P, f"If you have any **questions relating to data protection**, please contact Data Protection Officer, Queens’ Building, Mile End Road, London, E1 4NS or {E_DPO} or 020 7882 7596."),
]
CF_INVESTIGATOR = f"I ({CAN} / {HEER}, delete as appropriate) confirm that I have carefully explained the nature, demands and any foreseeable risks (where applicable) of the proposed research to the participant and provided a copy of this form."
CF_CONTACTS = [
    (H, "Contact details"),
    (P, f"Principal Investigator (supervisor for student projects): {SUP}, Queen Mary University of London, {E_SUP}"),
    (P, f"Student Investigators: {CAN}, {E_CAN}; {HEER}, {E_HEER}"),
]

# ------------------------------------------------------------------ Debrief (screen + paper copy)
DEBRIEF = [
    (H, "Study title"),
    (P, TITLE),
    (H, "Version number and date"),
    (P, f"Version {VERSION}: {DATE_DOTS}"),
    (H, "Thank you for taking part"),
    (P, "This study tested whether the movement of the striped pattern inside a progress bar changes how fast the bar seems to finish. It reproduces Study 2 of a published paper: Harrison, C., Yeo, Z. and Hudson, S. E. (2010) ‘Faster Progress Bars: Manipulating Perceived Duration with Visual Augmentations’, Proceedings of CHI 2010."),
    (H, "What was being compared?"),
    (P, "In every trial, **both progress bars were set to take the same time: five seconds**. Both filled at the same steady speed from left to right. The only difference was the striped (‘ribbed’) pattern inside the bar. It either stood still or moved forwards or backwards, at a steady speed, speeding up or slowing down. We want to find out whether these movements change which bar seems faster."),
    (H, "Why did we not tell you this before?"),
    (P, "Knowing that the durations were equal could have changed how you judged the bars. Your answers describe your own impression. There were no right or wrong answers. If you stopped early, this explanation applies to the trials you saw."),
    (H, "Your data and your choices"),
    (UL, ["Your participant code is {participant_id}. Please keep it if you may want to contact us about your data.",
          f"You can ask to see or delete your data **{WITHDRAW}** by emailing {CAN} ({E_CAN}) or {HEER} ({E_HEER}) and giving your code. After that you will not be able to request withdrawal. Your legal data protection rights are not affected.",
          f"Your answers are labelled only with your code and are kept on the researchers’ password-protected laptop and Queen Mary’s secure OneDrive. Only {CAN}, {HEER} and our supervisor can see them. They will be deleted after the project has been marked and the appeal period has ended."]),
    (H, "If you feel unwell"),
    (P, "If watching the bars made you feel unwell or uncomfortable, please tell the researcher and take a break. If you still feel unwell, contact a medical professional (in the UK, you can call NHS 111)."),
    (H, "Please keep the secret"),
    (P, "Please do not tell other people who might take part that the bars had equal durations, until they have finished the study."),
    (H, "Questions or concerns"),
    (P, f"{CAN}: {E_CAN} · {HEER}: {E_HEER} · Supervisor, {SUP}: {E_SUP}"),
    (P, f"If you have a complaint that you feel you cannot discuss with the researchers, contact the Research Ethics Facilitators at {E_ETHICS}. Please give the study title and the researchers’ names."),
]

# ------------------------------------------------------------------ Recruitment message
ADVERT = [
    (H, "Study title"),
    (P, TITLE),
    (H, "Version number and date"),
    (P, f"Version {VERSION}: {DATE_DOTS}"),
    (H, "Can you spare 15 minutes for a short experiment on campus?"),
    (P, "We are student researchers at Queen Mary University of London. For our Research Methods module, we are reproducing a published experiment about how people judge the speed of progress bars on a computer screen."),
    (H, "What would I do?"),
    (P, f"You take part once, in person, in {LOCATION}. On our laptop, you watch pairs of progress bars and say which one seemed faster. It takes about 15 minutes."),
    (H, "Who can take part?"),
    (UL, ["Adults aged 18 or over.",
          "Normal or corrected-to-normal vision (glasses or contact lenses are fine).",
          "Please do not take part if you have photosensitive epilepsy, or if flashing lights or moving striped patterns have caused you seizures, headaches or discomfort."]),
    (H, "Anything else?"),
    (P, "Taking part is voluntary and unpaid, and you can stop at any time. Before you start, we will give you a Participant Information Sheet to read and you can ask us any questions."),
    (P, f"To take part or ask a question, talk to us or email {CAN} ({E_CAN}) or {HEER} ({E_HEER}). Supervisor: {SUP} ({E_SUP})."),
]
