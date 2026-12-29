# Setting up the website chat

The chat box on ascotphotography.uk answers questions about the business and takes enquiries (name, email, job details). Each enquiry is:

- saved to your Supabase database and shown in the **Enquiries** tab at dylanalcoy.com/admin,
- emailed to you through Formspree (same as the contact form),
- optionally posted to a Discord channel.

The OpenAI key is stored in Supabase only. It is never in the website code. About 10 minutes, done once.

## 1. Create the database tables

1. Open **supabase.com**, then your project (the one behind dylanalcoy.com).
2. Left menu: **SQL Editor**, then **New query**.
3. Copy all of [`update-3-chat-leads.sql`](https://github.com/Siipy/web2site/blob/main/supabase/update-3-chat-leads.sql) from the web2site repo, paste it in and click **Run**. You should see "Success. No rows returned".

## 2. Make an OpenAI key

1. Go to **platform.openai.com**, then **API keys** (under your profile or Dashboard), then **Create new secret key**.
2. Name it `ascotvisuals chat` and click **Create**. Copy the key (starts with `sk-`). Don't paste it anywhere except step 3.
3. Optional but sensible: **Settings > Limits**, set a monthly budget (e.g. $5).

## 3. Give the key to Supabase

1. In Supabase, left menu: **Edge Functions**, then **Secrets**.
2. Add a secret: Name `OPENAI_API_KEY`, Value: the key from step 2. Click **Save**.
3. Optional, for Discord alerts: in Discord open the channel's **Edit Channel > Integrations > Webhooks > New Webhook**, click **Copy Webhook URL**, then add a second secret named `DISCORD_WEBHOOK_URL` with that URL.

## 4. Add the chat function

Easiest (works from a phone): let GitHub deploy it.

1. In Supabase: click your avatar, **Account preferences > Access tokens > Generate new token**. Name it `github deploy`, pick an expiry, copy it.
2. On GitHub, open this repo: **Settings > Secrets and variables > Actions > New repository secret**. Name `SUPABASE_ACCESS_TOKEN`, paste the token, **Add secret**.
3. **Actions** tab > **Deploy chat function** > **Run workflow**. It goes green in about a minute. It also redeploys by itself whenever the function changes.

Or by hand: **Edge Functions > Deploy a new function > Via Editor**, name it `ascot-chat`, paste in [`supabase/functions/ascot-chat/index.ts`](supabase/functions/ascot-chat/index.ts), deploy, then turn **off** "Verify JWT" in its settings.

## 5. Try it

Open ascotphotography.uk, click **Ask us a question** and send a test enquiry with your own email. It should appear in the Enquiries tab of your dashboard and in your inbox.

---

## Cost and limits

- Model: `gpt-5.4-nano`, roughly £0.001 per message. $10 lasts a long time.
- At most **200 chat messages a day** for the whole site and **30 per visitor**. After that the chat tells people to email you, until midnight (UTC).
- To change these, add secrets `DAILY_LIMIT` or `VISITOR_LIMIT` with a number. `OPENAI_MODEL` switches the model.
- Formspree's free plan includes 50 emails a month, shared with the contact form. Enquiries are always saved in the dashboard even if that runs out.

## Changing what the chat knows

The facts it uses (services, area, hours, rules like "never quote prices") are in `SYSTEM_PROMPT` near the top of `index.ts`. Edit it there and push to main; GitHub redeploys it. Or ask Claude to do it.

## The dashboard's functions

The dashboard has two functions of its own, `enquiry-reply` (AI reply drafts and sending) and `admin-automations` (automatic emails). Their code is in the web2site repo, but they deploy from here, with the same token as the chat:

**Actions** tab > **Deploy dashboard functions** > **Run workflow**. It takes the latest code from web2site, and it goes green in about a minute. Press it after merging a change to either of them. There's nothing to paste into Supabase, and "Verify JWT" stays off by itself.

If it goes red, open the run to see why. The usual reason is that the token has expired: make a new one as in step 4, and paste it over the old `SUPABASE_ACCESS_TOKEN`.

## Turning it off

Delete the two chat `<script>` tags near the bottom of `index.html`, or pause the function in Supabase. The contact form keeps working either way.
