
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
  title: `Privacy Policy | ${PRODUCT}`,
  description: `How ${PRODUCT} collects, uses, and protects your information.`,
};

const H2 = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mb-3 mt-9 text-[22px] font-bold leading-snug tracking-tight text-stone-900 sm:mb-4 sm:mt-12 sm:text-[28px]">
    {children}
  </h2>
);

const H3 = ({ children }: { children: React.ReactNode }) => (
  <h3 className="mb-2.5 mt-6 text-[17px] font-bold text-stone-900 sm:mb-3 sm:mt-8 sm:text-[19px]">
    {children}
  </h3>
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

const ROWS = [
  {
    name: 'Supabase',
    use: 'User authentication, account management, and chat history storage.',
    data: 'Account information, authentication data, conversations, messages, and saved history.',
  },
  {
    name: 'Groq',
    use: 'Processing prompts and generating AI responses.',
    data: 'Messages and relevant conversation context submitted for AI processing.',
  },
  {
    name: 'Vercel',
    use: 'Website hosting and running application services.',
    data: 'Technical request information and server logs, as handled by the hosting platform.',
  },
];

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-white text-stone-800 antialiased">
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-8 sm:px-6 sm:pb-24 sm:pt-16">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-stone-900 sm:text-[40px]">
          {PRODUCT} Privacy Policy
        </h1>

        <p className="mt-1 text-[14px] text-stone-500 sm:text-[15px]">
          Last Updated: {UPDATED}
        </p>

        <div className="mt-3 break-words text-[16px] leading-[1.75] sm:mt-4 sm:text-[17px] sm:leading-[1.8]">
          <p className="mb-0">Welcome to {PRODUCT}.</p>

          <H2>Introduction</H2>
          <P>
            {PRODUCT} is a personal AI assistant created and operated by {OWNER}.
            It helps users with questions, writing, learning, coding, planning,
            and other general tasks using artificial intelligence.
          </P>
          <P>
            This Privacy Policy explains what information we collect, how we
            use it, which service providers process it, and what choices you
            have when using {PRODUCT}.
          </P>

          <H2>Information We Collect</H2>

          <H3>Account Information</H3>
          <UL>
            <li>
              <B>Login details:</B> Your email address and other account
              information needed to create and manage your account.
            </li>
            <li>
              <B>Authentication:</B> Login and session information processed
              through Supabase Authentication. Your password is handled by
              the authentication provider and is not stored by us as plain
              text.
            </li>
          </UL>

          <H3>Chats and User Content</H3>
          <UL>
            <li>
              <B>Your messages:</B> Questions, prompts, instructions, and
              other content you enter into Zaplo.
            </li>
            <li>
              <B>AI responses:</B> Responses generated for your conversations.
            </li>
            <li>
              <B>Chat history:</B> Conversations and related information
              stored in our Supabase database so you can access your previous
              chats.
            </li>
          </UL>

          <H3>Technical Information</H3>
          <P>
            Our hosting and infrastructure providers may process technical
            information such as IP addresses, browser details, request
            information, and server logs to operate, maintain, and secure
            the service.
          </P>

          <H2>How We Use Your Information</H2>
          <UL>
            <li>To create and manage your account and login sessions.</li>
            <li>To receive your messages and generate AI responses.</li>
            <li>To save and display your chat history.</li>
            <li>To maintain, troubleshoot, and improve the application.</li>
            <li>To protect the service against misuse and unauthorized access.</li>
            <li>To respond to questions and support requests.</li>
          </UL>

          <H2>How AI Processing Works</H2>
          <P>
            When you send a message to Zaplo, your prompt is processed by the
            application and sent to the Groq API to generate an AI response.
            Relevant conversation context may also be included so the AI can
            understand follow-up questions.
          </P>
          <P>
            Groq processes the submitted information according to its own
            services, terms, and privacy practices. We do not control the
            independent data-handling policies of third-party AI providers.
          </P>
          <P>
            Please do not enter passwords, payment card information, private
            keys, authentication codes, or other sensitive personal information
            into the chat.
          </P>

          <H2>Chat History and Database Storage</H2>
          <P>
            Zaplo uses Supabase for authentication and database storage.
            Conversations and chat history are stored in the database so that
            users can access their previous conversations.
          </P>
          <P>
            Your saved conversations are associated with your account. You
            should keep your login credentials private and avoid sharing your
            account with other people.
          </P>
          <P>
            Chat history remains stored until it is deleted through available
            application features or an applicable account-deletion process.
            Deleted information may remain temporarily in backups or system
            records, depending on the retention practices of the relevant
            service providers.
          </P>

          <H2>Third-Party Service Providers</H2>
          <P>
            Zaplo relies on third-party providers to deliver its core
            functionality. These providers process information as necessary
            to perform their services.
          </P>

          <div className="mb-4">
            <div className="hidden overflow-hidden border border-stone-300 sm:block">
              <table className="w-full border-collapse text-left text-[15.5px]">
                <thead>
                  <tr className="border-b border-stone-300 bg-stone-50">
                    <th className="px-4 py-3 font-bold text-stone-900">Service</th>
                    <th className="px-4 py-3 font-bold text-stone-900">Purpose</th>
                    <th className="px-4 py-3 font-bold text-stone-900">Information processed</th>
                  </tr>
                </thead>
                <tbody className="align-top">
                  {ROWS.map((r) => (
                    <tr key={r.name} className="border-b border-stone-200 last:border-b-0">
                      <td className="px-4 py-3">{r.name}</td>
                      <td className="px-4 py-3">{r.use}</td>
                      <td className="px-4 py-3">{r.data}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 sm:hidden">
              {ROWS.map((r) => (
                <div
                  key={r.name}
                  className="border border-stone-300 p-3.5 text-[15px] leading-relaxed"
                >
                  <div className="font-bold text-stone-900">{r.name}</div>
                  <div className="mt-1.5">
                    <span className="font-semibold text-stone-900">Purpose: </span>
                    {r.use}
                  </div>
                  <div className="mt-1">
                    <span className="font-semibold text-stone-900">Information: </span>
                    {r.data}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <P>
            We may also disclose information when required by law or when
            reasonably necessary to protect the service, its users, or our
            legal rights.
          </P>

          <H2>Data Retention and Deletion</H2>
          <P>
            Your account information and saved conversations are retained
            while needed to provide the service and maintain your account.
          </P>
          <P>
            You can use any available chat-deletion feature to remove saved
            conversations. For requests involving account information or
            personal data, contact us at <Mail />.
          </P>
          <P>
            We will review deletion requests and take appropriate steps.
            Certain information may need to be retained temporarily for
            security, legal, backup, or operational reasons.
          </P>

          <H2>Cookies and Authentication Sessions</H2>
          <P>
            Zaplo and its authentication provider may use cookies or similar
            browser storage to maintain login sessions, support authentication,
            and remember necessary application settings.
          </P>
          <P>
            Blocking these technologies may affect your ability to log in or
            use certain features.
          </P>

          <H2>Security</H2>
          <P>
            We use third-party infrastructure and reasonable technical
            measures to help protect information. Connections to the service
            use HTTPS where supported, and authentication is handled through
            Supabase.
          </P>
          <P>
            However, no internet service or electronic storage system can be
            guaranteed to be completely secure. Please use a strong, unique
            password and keep your account credentials private.
          </P>

          <H2>Your Privacy Choices</H2>
          <UL>
            <li>You can manage your account through the available login features.</li>
            <li>You can delete conversations using available chat controls.</li>
            <li>
              You can contact us to request access to, correction of, or
              deletion of your personal information.
            </li>
            <li>
              You can stop using Zaplo whenever you choose.
            </li>
          </UL>

          <H2>Children's Privacy</H2>
          <P>
            Zaplo is not intended for children under 13. We do not knowingly
            collect personal information from children under 13. If you
            believe a child has provided personal information, please contact
            us so we can review the matter.
          </P>

          <H2>International Data Processing</H2>
          <P>
            Our service providers may process or store information on servers
            located in countries other than your own. As a result, your
            information may be subject to the laws of those locations.
          </P>

          <H2>Changes to This Policy</H2>
          <P>
            We may update this Privacy Policy as Zaplo develops or its
            services change. Any updates will be reflected by changing the
            date at the top of this page. We encourage you to review this
            policy periodically.
          </P>

          <H2>Contact Us</H2>
          <P>
            If you have questions, privacy concerns, or requests about your
            personal information, contact:
          </P>
          <P>
            <B>{OWNER}</B>
            <br />
            Email: <Mail />
          </P>
        </div>

        <div className="mt-12 border-t border-stone-200 pt-5 text-[14px] text-stone-500 sm:mt-14 sm:pt-6">
          <Link href="/terms" className="hover:text-stone-900">
            Terms of Service
          </Link>
          <span className="mx-3">·</span>
          <Link href="/privacy" className="font-medium text-stone-900">
            Privacy Policy
          </Link>
        </div>
      </div>
    </div>
  );
}
