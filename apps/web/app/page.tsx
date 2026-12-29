import {
  ArrowRight,
  ArrowUpRight,
  CircleArrowDown,
  Download,
  Eye,
  EyeOff,
  LaptopMinimalCheck,
  LockKeyhole,
  Plus,
  ScanLine,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import Image from "next/image";
import { Brand } from "@/components/brand";
import { Comparison } from "@/components/home/comparison";
import { HeroArt } from "@/components/home/hero-art";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { examples } from "@/generated/examples";
import { tools } from "@/lib/tools";
import "./landing.css";

export const metadata = {
  title: "QuantumLens | Preview your Zcash privacy",
  description:
    "See what a Zcash payment would reveal on the blockchain. Compare examples or run a private simulation in your browser without connecting a wallet.",
};

const questions = [
  [
    "Do I need Zcash to try it?",
    "No. Choose the address types and try an example amount. The migration tool uses fictional balances. You never need to connect a wallet or enter a seed phrase or private key.",
  ],
  [
    "Can QuantumLens send a payment?",
    "No. The simulator models a payment. It cannot access funds, sign transactions or send anything to the Zcash network.",
  ],
  [
    "Does hidden mean nobody can see it?",
    "Hidden means someone reading the public blockchain can’t see that detail directly. The recipient still knows how much they received. Timing and other public information can also offer clues.",
  ],
  [
    "Will my wallet produce the same result?",
    "The example assumes one sender type, one recipient and no extra public outputs. Both shielded addresses use the same pool. Your wallet may add change, use another pool or split the payment. Review its final preview before sending.",
  ],
  [
    "What happens when I close the simulator?",
    "QuantumLens keeps the payment in this tab. Use Clear session in Privacy center before leaving a shared device. Your browser, clipboard and extensions may keep their own copies.",
  ],
];

function Launch() {
  return (
    <Button asChild size="lg" className="ts-button">
      <a href="/simulator/">
        Open simulator <ArrowRight size={20} aria-hidden="true" />
      </a>
    </Button>
  );
}

function AddressSample() {
  return (
    <div className="address-art" aria-hidden="true">
      <div className="scan-sample">
        <ScanLine size={30} />
        <span>u1</span>
        {"•".repeat(15)}
      </div>
      <svg viewBox="0 0 400 70" fill="none" preserveAspectRatio="none" aria-hidden="true">
        <path
          d="M200 0V12C200 56 93 13 93 70M200 12C200 56 307 13 307 70"
          stroke="currentColor"
          strokeDasharray="4 4"
        />
      </svg>
      <div>
        <span>
          <Eye size={18} />
          Transparent
        </span>
        <span>
          <ShieldCheck size={18} />
          Shielded
        </span>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="landing" id="top">
      <a className="skip-link" href="#overview">
        Skip to content
      </a>
      <SiteHeader current="home" />
      <main>
        <section id="overview" className="home-hero home-width" aria-labelledby="hero-title">
          <div className="hero-message">
            <h1 className="ts-title" id="hero-title">
              Know what
              <br />
              <span>you reveal.</span>
            </h1>
            <p>
              See which addresses and amounts a Zcash payment would reveal. Try it without
              connecting a wallet.
            </p>
            <div className="hero-actions">
              <Launch />
              <a className="example-link" href="#example">
                <CircleArrowDown size={21} strokeWidth={1.6} aria-hidden="true" />
                Try an example
              </a>
            </div>
          </div>
          <HeroArt>
            <Image
              src="/zcash.webp"
              width={1488}
              height={1002}
              unoptimized
              loading="eager"
              alt=""
            />
          </HeroArt>
        </section>

        <section className="home-width trust" aria-label="Using QuantumLens">
          <div>
            <LaptopMinimalCheck />
            <div>
              <h2>Runs locally</h2>
              <p>Analysis stays on your device.</p>
            </div>
          </div>
          <div>
            <Wallet />
            <div>
              <h2>No wallet needed</h2>
              <p>Try a payment without sending funds.</p>
            </div>
          </div>
          <div>
            <EyeOff />
            <div>
              <h2>No analytics</h2>
              <p>We don’t track how you use the tools.</p>
            </div>
          </div>
        </section>

        <div className="home-width home-story">
          <Comparison />
          <section className="terms" aria-labelledby="inferable-title">
            <div>
              <h2 id="inferable-title">What does “inferable” mean?</h2>
              <p>Someone can work out the amount from other public details.</p>
            </div>
            <div>
              <p>
                Say you send from a transparent address to one shielded recipient. Anyone can see{" "}
                {examples.shielding.amount} ZEC enter the shielded pool. With just one recipient,
                that tells them how much you sent.
              </p>
              <a className="home-text-link" href="/simulator/#shielding-example">
                See this payment <ArrowUpRight size={17} />
              </a>
            </div>
          </section>

          <section
            className="home-split address-guide"
            aria-labelledby="address-title"
            id="addresses"
          >
            <div className="home-copy">
              <h2 id="address-title">What else can I check?</h2>
              <p>
                A single Zcash address can offer several ways to pay. Start with the address, then
                check which option your wallet selects.
              </p>
              <AddressSample />
            </div>
            <nav aria-label="More privacy checks" className="home-tasks">
              {tools.map(({ page, icon: Icon, task, description }) => (
                <a
                  key={page}
                  className="group flex items-center gap-4"
                  href={`/${page}/`}
                  aria-labelledby={`task-${page}`}
                  aria-describedby={`note-${page}`}
                >
                  <Icon className="text-link" size={23} strokeWidth={1.6} aria-hidden="true" />
                  <span className="grow">
                    <span id={`task-${page}`} className="block font-medium group-hover:text-link">
                      {task}
                    </span>
                    <span id={`note-${page}`} className="mt-1 block text-muted-foreground">
                      {description}.
                    </span>
                  </span>
                  <ArrowUpRight
                    className="text-muted-foreground group-hover:text-link"
                    size={18}
                    aria-hidden="true"
                  />
                </a>
              ))}
              <p className="mt-5 text-sm text-muted-foreground">
                Only use public addresses. Never enter private keys or seed phrases.
              </p>
            </nav>
          </section>
        </div>

        <section id="privacy" className="privacy-section" aria-labelledby="privacy-title">
          <div className="home-width home-split">
            <div className="home-copy">
              <h2 id="privacy-title">Run it offline.</h2>
              <p>
                QuantumLens checks addresses and amounts on your device. To use it without a
                connection, save the HTML file and open it in your browser.
              </p>
              <a className="home-text-link" href="/QuantumLens.html" download="QuantumLens.html">
                <Download size={18} />
                Download offline simulator
              </a>
              <small>
                The website host can see connection details when you load this page or download the
                file.
              </small>
            </div>
            <div className="privacy-print" aria-hidden="true">
              <svg
                width="448"
                height="376"
                viewBox="-224 -188 448 376"
                fill="none"
                aria-hidden="true"
              >
                {Array.from({ length: 28 }, (_, i) => i * 6).map((angle) => (
                  <ellipse
                    key={angle}
                    cx="0"
                    cy="0"
                    rx="178"
                    ry="81"
                    transform={`rotate(${angle})`}
                    stroke="currentColor"
                    strokeWidth="1.1"
                    strokeOpacity={angle % 24 ? 0.38 : 0.95}
                  />
                ))}
              </svg>
              <LockKeyhole size={64} />
            </div>
          </div>
        </section>

        <section className="home-width faq" id="faq" aria-labelledby="faq-title">
          <h2 id="faq-title">Common questions</h2>
          <div>
            {questions.map(([question, answer]) => (
              <details key={question} name="common">
                <summary>
                  {question}
                  <Plus size={21} />
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="home-end" aria-labelledby="final-title">
          <svg
            width="1400"
            height="350"
            viewBox="0 0 1400 350"
            preserveAspectRatio="none"
            fill="none"
            aria-hidden="true"
          >
            {Array.from({ length: 26 }, (_, i) => i * 9).map((offset) => (
              <path
                key={offset}
                d={`M-50 ${offset + 46}C260 ${430 - offset * 0.3} 270 ${354 - offset * 0.14} 700 340S1140 ${460 - offset} 1450 ${offset + 6}`}
                stroke="currentColor"
                strokeWidth={offset % 36 ? 0.7 : 1.2}
                opacity={offset % 36 ? 0.25 : 0.63}
              />
            ))}
          </svg>
          <h2 id="final-title">Preview your Zcash payment.</h2>
          <Launch />
        </section>
      </main>
      <footer className="home-footer home-width">
        <a href="#top" aria-label="QuantumLens back to top">
          <Brand />
        </a>
        <span>Privacy Matters.</span>
        <a href="/migration/">Migration simulator</a>
        <a href="/privacy/">Privacy center</a>
        <a href="#faq">FAQ</a>
      </footer>
    </div>
  );
}
