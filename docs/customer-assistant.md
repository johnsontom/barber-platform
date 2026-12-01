# Customer assistant

The **Ask Barber Finder** button appears on public and customer pages. It helps
customers search salons, compare menu prices and ratings, and understand booking,
platform fees, home visits, cancellations, accounts and messages. It is hidden
for administrator and salon manager sessions. There are no database migrations.

## Enable AI replies

Add these server-side values to the local `.env` file, then restart the
development server with `npm.cmd run dev`:

```dotenv
OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=gpt-5.4-mini
```

Keep the key out of browser code and version control. OpenAI API usage requires
an API project with billing/access configured; a ChatGPT subscription is separate.
Without a key, the assistant provides basic live salon search and website help.
Its label reflects this mode. Provider failures also fall back to these features.

AI answers use the OpenAI Responses API and three read-only tools: public salon
search, public salon details, and website guidance with current fee settings.
Only active salons in enabled categories are returned. The assistant has no
tools for private appointments, customer records, payments, mutations or messages.
Customers complete booking and payment through the existing pages.

Questions and a bounded history are sent to OpenAI when AI replies are enabled.
The widget explains this before entry. Requests use `store: false`; the application
does not save chat history to its database or browser storage. OpenAI's own API
data-handling policy also applies. The application logs error codes, not chat
messages or credentials.

The browser renders replies as plain text and builds links from server-generated
public records. Requests require a session token, have input and history bounds,
allow one active request per IP and at most 12 messages per minute per IP.
AI requests have a 25-second deadline, at most four responses/six tool calls and
1,200 output tokens per response. Increase limits only after reviewing traffic
and usage costs. Rate limits are per process, so a multi-instance deployment
should use a shared limiter store.

## Try it

- “Find a beard trim in London under £25.”
- Follow with “Show cheaper ones.”
- On a salon profile: “What services does this salon offer?”
- “How do I book an appointment?”
- “What are the booking fees?”
- “How do home appointments work?”

Search prices cover the selected service before travel and platform fees. Area
search matches the listed town or address; the homepage location search provides
distance ordering. Search returns up to five results from a bounded set of 60
matches, and menu/team entries are previews. The booking page remains the source
for live availability and the full quote.

## Validation

`npm.cmd test` covers tool calls, fallback answers, request controls and the
shipped widget's chat, error and reset behavior. `npm.cmd run test:assistant:mysql`
checks real search filters and listing visibility in an isolated database.
`npm.cmd run check` checks JavaScript syntax and all Pug templates. Mocked API
checks do not incur provider charges; a live AI reply requires the configured key.

API references:
- https://developers.openai.com/api/docs/guides/function-calling
- https://developers.openai.com/api/docs/models/gpt-5.4-mini
