// FAQ page (1.0.4): short answers to the questions that come up when using the app.
import React from 'react';
import { CircleHelp } from 'lucide-react';

export const FAQ_ITEMS: ReadonlyArray<{ q: string; a: string }> = [
  {
    q: 'Do I need an AI key?',
    a: 'No. Without a key, documents are read, cleaned and turned into a digest on this device, and the offline voice reads aloud. A Gemini, Claude or ChatGPT key adds AI-written digests, answers to your own questions and feed TL;DRs written by AI. Gemini and ChatGPT keys also add their online voices.',
  },
  {
    q: 'Where do I add or change my key?',
    a: 'Settings > AI provider & API keys > Open key settings. Choose Gemini, Claude or ChatGPT, paste the key and save. You can change or remove it the same way.',
  },
  {
    q: 'Where is my data kept?',
    a: 'On this device. Documents, notes, flashcards and feed items are stored in the app. Your key is stored encrypted: by Windows on a PC, and with the Android Keystore on a phone. Text is sent to the AI provider you chose only when you use an AI feature with a key set.',
  },
  {
    q: 'Why does Listen take a moment to start the first time?',
    a: 'The offline voice has to load into memory before it can speak, which takes longest the first time after the app opens. After that, Listen starts with a short first sentence and prepares the next part while the current one plays. Turn on Settings > Read aloud > "Prepare the offline voice when the app opens" to load it in the background at start.',
  },
  {
    q: 'Does it keep reading with the screen off?',
    a: 'Yes on Android. While reading aloud, a notification stays up with Back, Play/Pause and Forward controls that also work from the lock screen, your car, or a headset. If Android still stops reading after a few minutes with the screen off, open the app info in Android Settings and set Battery use to Unrestricted.',
  },
  {
    q: 'What does the Solution button on a CVE do?',
    a: 'It appears on feed items that name a CVE. The app gathers the official facts: CISA\'s KEV entry and required action, and NVD\'s record with affected and fixed versions, the weakness, the score and patch or advisory links. With an AI key (and the TL;DR setting on AI), the AI writes the steps, fixed versions, workarounds and how to spot exploitation from those facts only. Offline or without a key, the note is built from the facts on this device. Links always come from NVD and CISA, never from the AI. Solutions are saved under Feeds > Saved solutions, can be searched, and sync to your private repo with the rest of the library. Check the vendor advisory before acting on AI-written steps.',
  },
  {
    q: 'How does cloud sync work?',
    a: 'Settings > Cloud sync connects this device to your own private GitHub repo with a fine-grained token (that repo only, Contents: Read and write) and a passphrase. Books (their full text), reading place, notes, flashcards, quiz progress and feed settings sync, so a book added on Windows can be read and heard in full on the phone. Everything is encrypted with your passphrase before upload; GitHub sees only scrambled files. Sync runs at start, about 20 seconds after a change and every 15 minutes. If the same item changed on both devices, the newer change is kept and the other is listed in Settings. Original PDFs are not uploaded: keep them in OneDrive and open them there when you need the page layout or pictures.',
  },
  {
    q: 'On Windows, what happens when I close the window?',
    a: 'The app keeps running in the system tray, so reading aloud and security alerts carry on. Click the tray icon to open it again; right-click it for Play / pause reading or Quit. File > Quit (Ctrl+Q) also closes it fully. Keyboard media keys, headset buttons and the Windows media controls pause, resume and skip reading.',
  },
  {
    q: 'What does "not confirmed" mean in a digest?',
    a: 'The app checks each digest point against the pages it cites. A point marked "not confirmed" could not be matched to its page: check that page before relying on it.',
  },
  {
    q: 'What are Brief, Core and Full?',
    a: 'Three depths of the same Book Digest. Brief shows the few key ideas; Core adds the main details, actions and watch-outs; Full shows everything the digest found, with the chapter map.',
  },
  {
    q: 'What is the TL;DR on a feed item?',
    a: 'Tap TL;DR on any feed item. The app fetches the article and gives three short lines. With a key and the TL;DR setting on AI, the AI writes them from the article text only. Offline, without a key, or with the setting on "This device only", the app picks the article\'s own three most useful sentences. The label says which was used. Listen reads the TL;DR when there is one.',
  },
  {
    q: 'How do background security alerts work, and what about battery?',
    a: 'On Windows the same check runs while the app is open or in the system tray, and alerts show as Windows notifications. On Android, Settings > Security feeds > Background security alerts checks only CISA KEV (and recent NVD critical CVEs if you pick KEV + critical) about every 30 minutes when the phone has a connection, even with the app closed. Turning alerts on marks current items as seen so old ones never fire, and at most 5 alerts are posted per check with exploited items first. The check uses Android WorkManager and very little battery, though aggressive battery savers can delay checks — set Battery use to Unrestricted in Android Settings if alerts arrive late.',
  },
  {
    q: 'Can I make quiz questions without a key or a connection?',
    a: 'Yes. On the Quizzes page, "+5 from the book (offline)" picks questions from the book\'s own text on this device, for any book in your library. Each answer quotes the sentence it came from. "Generate +5 Questions" uses AI when you are online with a key, and falls back to the book itself otherwise. Books added offline get 10 questions straight away.',
  },
  {
    q: 'How do I pin or unpin items on the bottom bar?',
    a: 'On a phone, tap More on the bottom bar and use Pin or Unpin next to any page or document. Settings > Bottom bar also lets you reorder them. The bar holds five items plus More.',
  },
  {
    q: 'Is the Android app different from the Windows app?',
    a: 'They do the same things. The Windows app runs a small local service on your PC; the Android app runs everything inside the app. Windows shows the pages across the top; phones use the bottom bar.',
  },
];

export function FaqView() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-5">
      <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
        <CircleHelp className="w-5 h-5 text-slate-500" />
        Questions and answers
      </h1>
      <div className="space-y-2">
        {FAQ_ITEMS.map((item) => (
          <details
            key={item.q}
            className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] px-4 py-3"
          >
            <summary className="cursor-pointer text-sm font-semibold text-slate-900 dark:text-slate-100">{item.q}</summary>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{item.a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
