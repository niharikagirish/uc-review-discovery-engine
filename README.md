# UC Discovery Engine

A one-page demo for an independent Urban Company repeat-booking study. Paste a customer
review and the app asks an AI model (through Lovable AI, server-side) to label it against the
study's discovery questions. It then runs automatic checks on the answer and corrects labels
the review text does not support. The page also shows the evidence from the original n8n
research run and offers the workflow for download.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://uc-review-discovery-engine.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/ef878f5f-f0ef-4893-8428-b017be093a2a).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
