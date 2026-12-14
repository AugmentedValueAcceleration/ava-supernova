# Privacy Policy — Ava Supernova

**Last updated:** 14 December 2026

Ava Supernova is an open-source AI coding agent. This policy explains what the extension keeps on your computer, what it sends, and where. The full policy for every Ava app is at [avasupernova.com/privacy](https://avasupernova.com/privacy).

There are no accounts. Ava runs on your own API keys, and almost everything stays on your computer.

## What Stays on Your Computer

| Data | Where | Sent to us |
|------|-------|------------|
| Conversations | Local (`~/.ava/`) | Never |
| Memory | Local (`~/.ava/memory/`) | Never |
| Tasks, journal, settings | Local (`~/.ava/`) | Never |
| API keys | Your operating system's keychain, shared with the Ava IDE | Never |
| Thumbs up/down on Ava's replies | Local (`~/.ava/feedback.json`) | Never |
| Captured training data (if you turn it on) | Local (`~/.ava/datasets/`) | Never |

Your thumbs up and down teach Ava on your computer. They are never sent anywhere.

## Where Data is Sent

### Your AI Provider
When you work with Ava, the extension sends your messages and the parts of your code she needs (open files, selected text, terminal output) **directly from your computer** to the AI provider whose key you added. Nothing passes through our servers. That provider's own privacy policy applies.

### Library Ratings
When you rate a course, recipe, exercise, workout or plan from the shared library, that rating is sent to us so everyone can see how well each one works. Only when you choose to rate something. We receive:

- Your rating (1 to 5) and the reason you picked, if any
- Any note you typed with it. Only we read it, to improve that item; it is never shown to anyone else
- Which item you rated, which part of it if it has parts, and your language
- A random identifier made on your computer (kept in `~/.ava/device-id`), so one person's rating counts once. It is not made from anything about you or your computer

Only the average rating and the number of ratings are shown to other people.

### Public Content from Our Website
Some features fetch public content from `avasupernova.com`, such as the course library, news and release notes. These requests carry the same random identifier. They never include your code, conversations or keys.

### No Screen Capture
The extension does **not** capture screenshots or record your screen.

### No Analytics
We do not use Google Analytics, Mixpanel, Segment or any other analytics or tracking. We do not sell or share your data with anyone.

## Your Control

- **Delete local data**: everything Ava keeps is in `~/.ava/` on your computer, and Settings can clear memory and other data.
- **Not rating** library items means nothing about you is sent to us at all.
- **Inspect**: all code is open source at https://github.com/AugmentedValueAcceleration/ava-supernova
- We never train on your data.

## Contact

For privacy questions or requests:
- Email: privacy@avasupernova.com
- GitHub: https://github.com/AugmentedValueAcceleration/ava-supernova/issues

## Changes

We update this policy as features change. Changes are noted in the release notes.

---

Ava Supernova is built by Augmented Value Acceleration Ltd, United Kingdom.
