# Self-Hosting Guide

Run Ava on models on your own computer: private, offline, and free to run.

## Overview

Ava works with any model server that speaks the standard API format (`/v1/chat/completions`): Ollama, LM Studio, vLLM, llama.cpp, LocalAI, Jan and others, on your machine or on a server of your own.

You set it up once, in any Ava app. The extension, the IDE and the CLI share the same list of servers (`~/.ava/local-servers.json`), and each server's API key, if it needs one, is kept in your system keychain, never in that file.

## Quick start

1. Install [Ollama](https://ollama.com/download) or [LM Studio](https://lmstudio.ai) and download a model.
   - Ollama: `ollama pull qwen3:8b` (any model from the Ollama library works).
   - LM Studio: download a model, then start the server from the **Developer** tab.
2. Open Ava's **Settings → Custom Model** in the extension or the IDE.
3. Ava looks for servers running on this computer and lists them under **Running on this computer**. Press **Add**.
4. Tick the models you want in the model picker, and press **Test**. Ava sends one real message and shows the reply, how long the first word took, and the speed in tokens a second.

Your models appear in the chat's model picker under **Local**. Changes apply as soon as you save, in both the extension and the IDE, with no restart; the CLI picks them up the next time it starts.

From the terminal, `ava` runs the same setup the first time if it has no other way to chat: it looks for servers, lists each model with what it can do, and tests the one you choose.

## Where Ava looks

Ava asks only this computer (`localhost`), on the usual port of each server:

| Server | Address |
|--------|---------|
| Ollama | `http://localhost:11434/v1` |
| LM Studio | `http://localhost:1234/v1` |
| llama.cpp server / LocalAI | `http://localhost:8080/v1` |
| vLLM | `http://localhost:8000/v1` |
| Jan | `http://localhost:1337/v1` |
| text-generation-webui | `http://localhost:5000/v1` |
| KoboldCpp | `http://localhost:5001/v1` |
| GPT4All | `http://localhost:4891/v1` |

A server on another port or another machine is added by its address, under **Add a server by its address**, with its API key if it needs one. You can keep several servers at once; each model goes to the server that serves it.

## What Ava learns about each model

When a server is added, Ava asks it what each model can do, and shows it next to the model:

- **Context window.** Ollama and LM Studio report each model's maximum. Ava sizes the window to what she needs, within that maximum, so a model isn't loaded larger than it has to be. If a server doesn't say, Ava asks you for the number.
- **Tools.** A model that can use tools gets them. Below a 64K window, Ava uses a smaller set of the essential tools (files, search, the terminal, git, memory) so the window is left for the work. A model that can't use tools gets plain chat, and Ava says so rather than pretending to edit files.
- **Images.** A model that can see gets the picture. For one that can't, Ava asks another local model that can see to describe it. Pictures for local models are never sent to a cloud model.
- **Thinking.** A thinking model's reasoning is shown as thinking, apart from the answer, whenever the server sends it apart (Ollama always does; LM Studio does with its reasoning setting on).

Model profiles (**Settings → Advanced**) include your local models too, so you can set each one's temperature and maximum output.

## Choosing a model

- For coding with tools (editing files, the terminal, git), choose a model that reports **uses tools**.
- Bigger models follow instructions better; small ones (under about 4B) are best for chat.
- Speed depends on your graphics card. The **Test** button tells you what you will actually get.

## Troubleshooting

**Nothing found under "Running on this computer".** The server isn't running, or is on another port. Start it (Ollama: `ollama serve`, or open the app; LM Studio: start the server in the Developer tab) and press **Look again**, or add it by its address.

**The first answer is slow.** The model is being loaded into memory. Later answers are faster.

**A server on another machine can't be reached.** By default, Ollama only listens on its own computer. On that machine, start it with `OLLAMA_HOST=0.0.0.0 ollama serve`, then add `http://<that-machine>:11434/v1`. Only do this on a network you trust, or put the server behind a key.
