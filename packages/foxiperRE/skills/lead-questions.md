---
name: lead-questions
version: 1.0.0
sources:
  - evyevans/realtyskills skills/leads-and-prospecting/lead-qualification-engine/SKILL.md @ 71da7fb2aa8eb4fdde53afd8cf070d9825aa2ed4 (MIT)
  - KRASA-AI/real-estate-ai-skills skills/sales/lead-qualification-bant.md @ 2992b83b51b1a3ed696200ea14a450dc01720d75 (MIT)
changes:
  - Questions only. No score, tier, routing or prediction.
  - Removed the recon pass, so nothing about a person is looked up.
  - The queue order is worked out by the app's code from promises, stated deadlines and time since contact.
  - Not sent to a model. The questions below are shown to the agent as they are.
---
## Buyer
- What made you start looking now?
- What does the home need to have, and what would be nice to have?
- Have you spoken with a lender, and is there a monthly payment you want to stay under?
- Is there a date you need to be moved by?
- Is anyone else part of the decision?
- Which places do you need to get to regularly, and how long a drive is too long?

## Seller
- What has you thinking about selling?
- Is there a date you need to be out by, or one you can't move before?
- What have you changed or repaired since you bought it?
- Do you have a price in mind, and what is it based on?
- Do you need to buy your next place before this one closes?
- What would make this feel like it went well?
