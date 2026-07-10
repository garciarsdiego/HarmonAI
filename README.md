# HarmonAI

[![Version](https://img.shields.io/badge/version-v0.1-151515)](https://github.com/garciarsdiego/HarmonAI/releases/tag/v0.1)
[![License: MIT](https://img.shields.io/badge/license-MIT-7b61ff.svg)](LICENSE)

HarmonAI is a desktop-first harmony workstation for building chord progressions, exploring tonal relationships, generating voices, hearing results, and exporting musical material. Its theory and audio tools work locally; OpenAI-assisted suggestions are optional.

## Highlights

- Direct chord timeline with editing, fractional durations, inversions, voicings, reordering, duplication, and undo/redo.
- Key, mode, meter, tempo, style, notation, enharmonic spelling, concert pitch, and tonal-region controls.
- 12-TET, 19-TET, 24-TET, just intonation, and Pythagorean tuning.
- Linked circle of fifths, piano, fretboard, staff, and harmony graph views.
- Offline theory engine with modal borrowing, secondary dominants, tritone substitution, related tonalities, and functional analysis.
- Voice-leading editor with playable ranges, common-tone preservation, and parallel perfect-interval analysis.
- Piano, acoustic guitar, clean guitar, distorted guitar, pad, synthesizer, bass, and voice instruments.
- Playback, loop, count-in, metronome, mixer, MIDI capture, and microphone recording.
- Local projects, snapshots, history, favorites, templates, A/B comparison, compressed share links, and PWA support.
- JSON, MIDI, MusicXML, WAV, PNG, and PDF exports.

## Run locally

Requirements: Node.js 20.9 or newer.

```bash
git clone https://github.com/garciarsdiego/HarmonAI.git
cd HarmonAI
npm install
npm run dev
```

Open `http://localhost:3000`.

## Optional OpenAI configuration

Copy `.env.example` to `.env.local` and provide a project API key:

```env
OPENAI_API_KEY=your_key_here
OPENAI_MODEL=gpt-5.5
```

`OPENAI_API_KEY` is read only by the server route in `src/app/api/suggestions/route.ts`; it is never included in the browser bundle. Without a key, HarmonAI continues to provide local theory suggestions.

For self-hosted deployments behind a reverse proxy, set `TRUST_PROXY_HEADERS=true` only when that proxy removes client-supplied forwarding headers. The suggestions endpoint otherwise ignores those headers for rate limiting.

## Validation

```bash
npm run check
```

This runs ESLint, strict TypeScript checking, Vitest, and a production Next.js build.

## Production

```bash
npm run build
npm run start
```

Configure the optional OpenAI environment variables in the hosting provider. Deploy behind HTTPS so microphone, MIDI, service-worker, and clipboard features can use browser security APIs.

## Browser support

- Chrome or Edge desktop provides the broadest feature set, including Web MIDI.
- Other current desktop browsers support the editor, theory engine, playback, storage, and most exports; MIDI availability varies.
- Microphone and service-worker features require HTTPS outside localhost.

## Data and audio policy

Projects and recordings stay in the current browser unless the user exports or shares them. Shared URLs and ordinary JSON project files do not include microphone takes. Use **Project archive** to create a self-contained backup with its recordings; archives can be up to 50 MB when imported. Included instruments are synthesized and do not redistribute third-party sample libraries.

## License

HarmonAI is released under the [MIT License](LICENSE).
