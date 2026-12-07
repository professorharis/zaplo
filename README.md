# Zaplo — Personal AI Assistant

Zaplo is an AI-powered personal assistant designed to help users with everyday tasks, learning, writing, coding, research, and productivity.

Built with Next.js, React, and TypeScript, Zaplo integrates the Groq API to deliver AI-powered conversations through a modern and responsive interface.

**Live Website:** https://zaplo.vercel.app/

## Features

- **AI-Powered Conversations** — Get assistance with questions, learning, writing, coding, and planning.
- **Streaming Responses** — Receive AI responses progressively.
- **Web Search** — Access web-based information through the assistant.
- **Document Support** — Upload and extract content from supported documents, including PDF and DOCX files.
- **Image Support** — Process images for supported AI-assisted tasks.
- **QR Code Scanning** — Detect and extract QR code information from images.
- **Conversation History** — Access previous conversations.
- **User Authentication** — Account authentication and user management.
- **Conversation Titles** — Generate titles for conversations automatically.
- **Responsive Design** — Use the assistant across desktop and mobile devices.

## Technology Stack

| Technology | Purpose |
|---|---|
| Next.js 16 | Full-stack React framework |
| React 19 | User interface |
| TypeScript | Type-safe development |
| Tailwind CSS 4 | Styling |
| Groq API | AI model integration |
| Supabase | Database and authentication |
| Vercel | Deployment |

## Project Structure

```text
zaplo/
├── app/
│   ├── api/
│   │   ├── ask-zaplo/
│   │   ├── extract-file/
│   │   └── generate-title/
│   ├── privacy/
│   └── terms/
├── components/
│   ├── Assistant/
│   ├── dashboard/
│   └── hooks/
├── lib/
│   ├── attachments.ts
│   ├── groqSse.ts
│   ├── masterPrompt.ts
│   ├── supabase.ts
│   └── webSearch.ts
├── public/
├── package.json
└── README.md
```

## Getting Started

### Prerequisites

- Node.js
- npm
- Git

### Installation

Clone the repository:

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
```

Navigate to the project directory:

```bash
cd zaplo
```

Install dependencies:

```bash
npm install
```

### Environment Variables

Create a `.env.local` file in the root directory.

Configure the required environment variables:

```env
GROQ_API_KEY=your_groq_api_key

NEXT_PUBLIC_SUPABASE_URL=your_supabase_project_url

NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
```

Add any other environment variables required by your project configuration.

**Security:** Never expose API secrets or commit your `.env.local` file to GitHub.

### Run Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Production Build

```bash
npm run build
```

Start the production server:

```bash
npm run start
```

## AI Integration

Zaplo integrates with the Groq API to generate AI-powered responses using an existing language model.

The application handles AI requests through its backend API and supports streaming responses.

Zaplo does not train its own AI model.

## Database and Authentication

Supabase is used for backend data management and authentication.

## Deployment

Zaplo is deployed on [Vercel](https://vercel.com/).

To deploy your own instance, connect your GitHub repository to Vercel and configure the required environment variables.

## Developer

**Muhammad Haris**

Computer Science Applicant  
AI-Assisted Project Builder

## License

This project is provided for educational and demonstration purposes. No open-source reuse license is granted unless a separate license is added.