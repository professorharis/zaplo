
import type { Metadata } from 'next';
import Link from 'next/link';
import React from 'react';

// ── PRODUCT INFORMATION ────────────────────────────────────────────────
const PRODUCT = 'Zaplo';
const OWNER = 'Muhammad Haris';
const EMAIL = 'support.zaplo@gmail.com';
const UPDATED = 'December 5, 2026';
// ───────────────────────────────────────────────────────────────────────

export const metadata: Metadata = {
  title: `Terms of Service | ${PRODUCT}`,
  description: `Terms and conditions for using ${PRODUCT}, a personal AI assistant.`,
};

const H2 = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mb-3 mt-9 text-[22px] font-bold leading-snug tracking-tight text-stone-900 sm:mb-4 sm:mt-12 sm:text-[28px]">
    {children}
  </h2>
);

const P = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-4">{children}</p>
);

const UL = ({ children }: { children: React.ReactNode }) => (
  <ul className="mb-4 list-disc space-y-2.5 pl-5 sm:pl-6">
    {children}
  </ul>
);

const B = ({ children }: { children: React.ReactNode }) => (
  <strong className="font-bold text-stone-900">{children}</strong>
);

const Mail = () => (
  <a
    className="text-blue-600 underline underline-offset-2 hover:text-blue-800"
    href={`mailto:${EMAIL}`}
  >
    {EMAIL}
  </a>
);

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-white text-stone-800 antialiased">
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-8 sm:px-6 sm:pb-24 sm:pt-16">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-stone-900 sm:text-[40px]">
          {PRODUCT} Terms of Service
        </h1>

        <p className="mt-1 text-[14px] text-stone-500 sm:text-[15px]">
          Last Updated: {UPDATED}
        </p>

        <div className="mt-3 break-words text-[16px] leading-[1.75] sm:mt-4 sm:text-[17px] sm:leading-[1.8]">
          <p className="mb-0">Welcome to {PRODUCT}.</p>

          <H2>Introduction</H2>
          <P>
            {PRODUCT} is a personal AI assistant created and operated by {OWNER}.
            It helps users with questions, writing, learning, coding,
            brainstorming, planning, and other general tasks using artificial
            intelligence.
          </P>
          <P>
            These Terms of Service explain the rules for using {PRODUCT}. By
            accessing or using the service, you agree to these terms and our{' '}
            <Link
              href="/privacy"
              className="text-blue-600 underline underline-offset-2 hover:text-blue-800"
            >
              Privacy Policy
            </Link>
            . If you do not agree, please stop using the service.
          </P>

          <H2>How {PRODUCT} Works</H2>
          <P>
            You can enter questions, instructions, or other content into
            {PRODUCT}, and it generates responses using an AI language model.
            The service uses the Groq API to connect with an existing AI model.
            Responses may be generated progressively through streaming.
          </P>
          <P>
            Depending on the features available, {PRODUCT} may assist with
            writing, explanations, programming, study, research, planning, and
            general productivity. Features may change or be unavailable from
            time to time.
          </P>

          <H2>AI Responses and Accuracy</H2>
          <P>
            <B>AI responses are not always correct.</B> {PRODUCT} generates
            responses automatically. It may misunderstand a question, provide
            incomplete information, produce outdated facts, or generate
            incorrect code and explanations.
          </P>
          <UL>
            <li>Check important facts using reliable sources.</li>
            <li>Review and test code before using it in a real project.</li>
            <li>
              Do not rely on an AI response as the only basis for an important
              decision.
            </li>
            <li>
              You are responsible for reviewing and deciding how to use the
              responses.
            </li>
          </UL>
          <P>
            {PRODUCT} is an assistance tool, not a substitute for qualified
            professional advice. It does not provide guaranteed medical,
            legal, financial, educational, or technical outcomes.
          </P>

          <H2>Your Responsibilities</H2>
          <P>
            You agree to use {PRODUCT} lawfully and responsibly. You are
            responsible for the questions, instructions, files, and other
            content you submit, as well as how you use the generated responses.
          </P>
          <UL>
            <li>Provide information that you have the right to share.</li>
            <li>
              Do not submit passwords, payment card details, private keys,
              authentication codes, or other highly sensitive information.
            </li>
            <li>
              Do not use the service to create harmful, fraudulent, abusive, or
              illegal content.
            </li>
            <li>
              Do not use generated code or instructions to attack systems,
              access accounts, or violate another person's rights.
            </li>
            <li>
              Do not attempt to disrupt, overload, reverse engineer, or
              interfere with the service.
            </li>
            <li>
              Do not bypass technical restrictions or misuse the service
              through automated requests.
            </li>
          </UL>
          <P>
            We may restrict or suspend access if we reasonably believe the
            service is being misused or these terms are being violated.
          </P>

          <H2>Your Content</H2>
          <P>
            You retain ownership of the content you submit to {PRODUCT}, to the
            extent you already own it. You are responsible for ensuring that
            you have permission to submit that content.
          </P>
          <P>
            You authorize {PRODUCT} to process your submitted content as
            necessary to provide the service, generate responses, maintain
            functionality, and work with the third-party providers described
            in our Privacy Policy.
          </P>
          <P>
            Do not submit confidential or sensitive information unless you
            understand and accept how it may be processed under our Privacy
            Policy.
          </P>

          <H2>Third-Party Services</H2>
          <P>
            {PRODUCT} relies on third-party services to operate. These may
            include Groq for AI processing and Vercel for hosting and
            deployment.
          </P>
          <P>
            Third-party services operate under their own terms and privacy
            policies. Their availability, performance, and policies are
            outside our control. Please review our Privacy Policy for more
            information about service providers and data processing.
          </P>

          <H2>Availability and Changes</H2>
          <P>
            We aim to keep {PRODUCT} useful and available, but we do not
            guarantee uninterrupted access. The service may experience
            maintenance, technical errors, delays, usage restrictions, or
            temporary downtime.
          </P>
          <P>
            We may modify, add, limit, or discontinue features as the product
            develops. We will try to provide notice of significant changes
            where reasonably possible.
          </P>

          <H2>Free Service</H2>
          <P>
            Unless a feature clearly states otherwise, {PRODUCT} is provided
            without a charge. Free access may be subject to usage limits,
            third-party API limits, or availability restrictions.
          </P>

          <H2>Ownership of {PRODUCT}</H2>
          <P>
            The {PRODUCT} name, branding, website design, and original
            materials are owned by {OWNER} or used with permission. These
            terms do not transfer ownership of the service or its materials
            to you.
          </P>
          <P>
            You may not copy, redistribute, or commercially exploit our
            branding or original materials without permission, except where
            permitted by applicable law.
          </P>

          <H2>Disclaimer of Warranties</H2>
          <P>
            {PRODUCT} is provided on an "as is" and "as available" basis, to
            the extent permitted by law. We do not guarantee that the service
            will always be accurate, secure, uninterrupted, error-free, or
            suitable for every purpose.
          </P>
          <P>
            We do not guarantee that AI-generated content will meet your
            expectations or produce a particular result.
          </P>

          <H2>Limitation of Liability</H2>
          <P>
            To the extent permitted by applicable law, {OWNER} is not
            responsible for indirect or consequential losses arising from
            your use of {PRODUCT}, including losses caused by reliance on
            inaccurate AI responses, service interruptions, or third-party
            services.
          </P>
          <P>
            Nothing in these terms excludes liability or rights that cannot
            legally be excluded under applicable law.
          </P>

          <H2>Suspension and Termination</H2>
          <P>
            You may stop using {PRODUCT} at any time. We may suspend or
            discontinue access if necessary to protect the service, its users,
            or comply with legal requirements.
          </P>

          <H2>Governing Law</H2>
          <P>
            These terms are governed by the laws of Pakistan, subject to any
            mandatory legal protections that apply to users.
          </P>

          <H2>Changes to These Terms</H2>
          <P>
            We may update these terms as {PRODUCT} develops. When we make
            changes, we will update the date shown at the top of this page.
            Continued use of the service after updated terms become effective
            means you accept the revised terms, where permitted by law.
          </P>

          <H2>Contact Us</H2>
          <P>
            If you have questions about these Terms of Service, contact us at{' '}
            <Mail />.
          </P>
        </div>

        <div className="mt-12 border-t border-stone-200 pt-5 text-[14px] text-stone-500 sm:mt-14 sm:pt-6">
          <Link href="/terms" className="font-medium text-stone-900">
            Terms of Service
          </Link>
          <span className="mx-3">·</span>
          <Link href="/privacy" className="hover:text-stone-900">
            Privacy Policy
          </Link>
        </div>
      </div>
    </div>
  );
}
