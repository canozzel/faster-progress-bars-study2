# Week 9 progress update – speaker script

Total: about 9 minutes. **Can: slides 1–5 (about 4.5 min). Heer: slides 6–10 (about 4.5 min).**

---

## Slide 1 – Title (Can, ~30 s)

Hi everyone, I'm Can, and this is Heer. Our project replicates a CHI 2010 paper by Harrison, Yeo and Hudson called "Faster Progress Bars". The paper has several studies, but we are only replicating Study 2. Today we'll show you where we are, what went wrong, what we learnt, an ethics issue we had to think about, and our plan until the final presentation.

## Slide 2 – What we are replicating (Can, ~60 s)

So what is Study 2 about? The question is simple: can the moving stripes inside a progress bar change how fast it feels?

In each trial you see two bars, one after the other. Both take exactly five seconds and fill at the same speed. The only thing that changes is the stripe pattern inside the bar. It can stand still, move forwards or move backwards, and it can keep a steady speed, speed up or slow down. That gives seven behaviours.

Every behaviour is compared with every other one, including itself, so that's 49 trials. After each pair, people say whether the first bar was faster, the second one, or whether they were equal.

The original study had 20 participants, and they found that bars with backwards-moving stripes felt faster.

## Slide 3 – Where we are (Can, ~50 s)

A quick note on our timeline. After Week 5 our team changed and we were given this paper, so we basically started again. That's why we don't have Week 5 targets to report.

Since then, we've gone through the paper line by line and written a replication specification. We built the experiment and tested it, and it's now running online. We also wrote the analysis scripts and checked them on simulated data, so they're ready when real data comes in.

The last step is ethics. We've sent our information sheet, consent form, debrief and recruitment message to our supervisor, and we won't recruit anyone until they're approved.

## Slide 4 – Rebuilding a study from a paper (Can, ~60 s)

The biggest surprise was how much the paper doesn't tell you. The original software isn't available, so we had to rebuild the stimulus from the text, one table and the figures.

Some examples. The paper only gives the start and end speed of the stripes, not what happens in between, so we assumed a linear change. It doesn't give the pixel size of their screen, so we worked it out from the numbers in the text, and it comes to about 4.3 pixels per millimetre. We measured the stripe colours from the figures. And things like the exact instructions, or how replays and ties were handled, are not reported at all.

For every gap we made a decision and wrote it down in a deviation list, so anyone can see what we chose and why.

## Slide 5 – Running it online (Can, ~50 s)

We are running the study online, so participants do it at home on their own laptop. That means there's no lab and nobody watching, so the software has to control the display.

First, people calibrate their screen by matching a bank card or using a ruler, so the bars have the same physical size on every screen. Timing is based on real elapsed time, so a 60 hertz and a 144 hertz screen both show exactly five seconds. If someone switches tab or resizes the window, that pair is shown again from the start. Answers are saved in the browser and on our server, so nothing is lost if the connection drops. And phones and tablets are blocked.

Now Heer will talk about the difficulties and what we learnt.

## Slide 6 – Difficulties so far (Heer, ~45 s)

Thanks, Can. So, the main difficulties.

First, the late restart. Changing paper after Week 5 left us less time for piloting and data collection.

Second, the missing parameters Can just mentioned. Every decision we make ourselves is a possible reason why our results could differ from the original.

Third, people's setups at home. Screens, zoom levels and refresh rates are all different. We've reduced this with calibration and checks, but we can't fully control it.

And fourth, ethics approval. We can't recruit anyone before approval, so our timeline depends on it.

## Slide 7 – What we have learnt (Heer, ~50 s)

What have we learnt so far?

One: a replication really starts with what the paper does not say. You read it very differently when you have to rebuild it.

Two: small display choices, like the speed profile or the size of the bar, could change what people see. So they need to be written down.

Three: analysis choices matter too. The original paper seems to pool all answers together for its tests. We will run that, but we'll also test per participant, because pooling can make results look more certain than they are.

And four: ethics and organisation took longer than building the experiment.

## Slide 8 – Ethics issue: is a little deception OK? (Heer, ~55 s)

The ethics issue we spent the most time on is deception.

In the original study, participants weren't told that both bars always last five seconds, and we do the same. If people knew, they would probably just answer "equal" every time, and the study wouldn't measure anything.

But we tried to keep it as small as possible. We never tell participants anything false; the information sheet simply says some details will be explained at the end. Right after the task, the debrief explains everything. And participants can ask us to delete their data until the 7th of December.

So we think withholding this one detail is justified here, because the risk is low and everything is explained straight away.

## Slide 9 – Next steps (Heer, ~45 s)

Our next steps. First, we need our supervisor's approval, and then we'll run a small pilot with two or three people to check the timing and the instructions.

After that, we'll recruit about 20 participants, the same as the original study, between late November and early December.

For the analysis, we'll repeat the original tests and add our per-participant analysis.

Final slides and materials are due on the 10th of December, and we present on the 11th.

## Slide 10 – Thank you (Heer, ~10 s)

That's where we are. Thank you for listening, and we're happy to take any questions.
