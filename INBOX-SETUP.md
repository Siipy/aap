# Setting up the hello@ascotphotography.uk inbox

When someone emails **hello@ascotphotography.uk**:

1. It goes to Resend, because the domain's MX record points there. It doesn't reach your old Fasthosts mailbox. You can always read the original, attachments included, in Resend under **Emails > Receiving**.
2. Resend hands it to the `inbound-email` function in Supabase.
3. The function saves it as an enquiry in the **Enquiries** tab at dylanalcoy.com/admin, tagged **email** (and the usual AI draft reply with a quote is written for you).
4. It sends the sender a short, branded AI first reply in the "we" voice: thanks, a line showing it understood, a question for anything missing, and "we'll get back to you personally". It never names you. It never mentions prices, dates, availability, CAA or insurance. If the AI's wording strays into any of those, a fixed polite reply goes instead.
5. If they reply and basic details are still missing (what the job is, where, roughly when, their name), the AI asks only for what's missing. Once it has them it says "we'll get back to you" and stops. It never pushes: if they say they don't know, dodge the questions or seem reluctant to talk to an automated assistant, it stops asking straight away with a short "no problem, we'll get back to you personally". It sends at most **3 replies** per conversation, and stops straight away once you've replied from the dashboard or marked the enquiry Replied or Closed. What they add fills in the enquiry's Job, Where, When and Phone.
6. It forwards a copy to **dylan@alcoy.co.uk** with what the AI replied. Hit reply on that copy and your answer goes straight to them.

About 15 minutes, done once. Do the web2site steps first (the SQL and the `enquiry-reply` redeploy), then these.

## 1. Let GitHub deploy the function

Nothing to do if the chat already deploys from GitHub: merging this pull request deploys `inbound-email` too. Check **Actions > Deploy chat functions** went green after the merge.

## 2. A Resend key that can read emails

Your current key can only send, and reading a received email needs a "Full access" key.

1. **resend.com > API Keys > Create API key**. Name `supabase inbox`, permission **Full access**, click **Add**. Copy the `re_…` key.
2. **Supabase > Edge Functions > Secrets > Add new secret**: Name `RESEND_INBOUND_KEY`, Value: that key. **Save**.

## 3. Your Resend inbound address

1. In Resend, open **Emails**, then the **Receiving** tab.
2. Click the **⋯** (more options) button and choose **Inbound address**. Copy it. It looks like `something@abc123.resend.app`.

You only need this address if you go back to the Fasthosts mailbox (step 5).

## 4. Point Resend at the function

1. In Resend: **Webhooks > Add webhook**.
2. Endpoint URL: `https://heeucijwwrmswehrhhyi.supabase.co/functions/v1/inbound-email`
3. Events: tick only **email.received**. Click **Add**.
4. Open the webhook and copy the **Signing secret** (starts with `whsec_`).
5. **Supabase > Edge Functions > Secrets > Add new secret**: Name `RESEND_WEBHOOK_SECRET`, Value: the signing secret. **Save**.

Optional: add `FORWARD_TO` with a different address if the copies shouldn't go to dylan@alcoy.co.uk.

## 5. Fasthosts: send a copy to Resend

Skip this while the domain's MX record points at Resend, as it does now: everything already goes there. Only if you ever point it back at Fasthosts:

1. Log in to **fasthosts.co.uk > Email**, then open **hello@ascotphotography.uk**.
2. Find **Forwarding** (on some accounts it's **Email forwarders** or **Mailbox settings > Forward**).
3. Add a forward to your Resend inbound address from step 3, and make sure **Keep a copy in the mailbox** is ticked (or that the mailbox stays as a destination). **Save**.

If hello@ is a forwarder rather than a mailbox, just add the Resend address as an extra destination next to the existing one.

## 6. Try it

From your personal email (not alcoy.co.uk or dylanalcoy.com, which are ignored on purpose to stop loops), send hello@ascotphotography.uk something like "Hi, could you film my house in Sunninghill?". Within a minute or so:

- you get an automatic reply in that personal inbox,
- dylan@alcoy.co.uk gets the forwarded copy,
- the enquiry shows in the dashboard, tagged **ascotvisuals · email**.

If nothing happens, check **Supabase > Edge Functions > inbound-email > Logs**, then the `inbound_emails` table (**Table Editor**): every email gets a row with what happened in `outcome` and `note`.

---

## What it skips (abuse limits)

- **Loops:** anything from ascotphotography.uk, alcoy.co.uk, dylanalcoy.com or Resend is ignored. Our own emails carry `Auto-Submitted` and `X-Ascot-Inbox` headers, so they're never answered.
- **Automatic mail:** out-of-office replies, bounces, mailing lists, newsletters and no-reply addresses are logged but not answered.
- **Spam and sales pitches:** the AI sorts these out. They're logged as `spam` but not added to the dashboard or answered.
- **Nothing is lost:** spam and automatic mail are still forwarded to you, labelled, because there is no other copy outside Resend. Add the secret `FORWARD_SKIPPED` = `false` to stop that.
- **If an email can't be sent on to you** (the limits below, or a fault), you get a short warning instead, at most 5 a day. The email itself is in Resend.
- **Attachments** aren't copied to you or the dashboard. The copy says how many there were, so open the original in Resend and save anything you need: Resend keeps emails for 30 days.
- **Testing:** an address that already has an enquiry in the last 30 days (for example your own Gmail after a test chat) counts as a follow-up: it's added to that enquiry and forwarded, with no automatic reply. Test from an address with no enquiries, or delete the old test enquiry first.
- **Follow-ups:** a new email from someone with an enquiry in the last 30 days is added to that enquiry and forwarded. The AI only answers it while basic details are missing on an email enquiry (3 replies at most). Website chat and form enquiries are left to you.
- **One automatic reply per address per week**, at most **20 a day** (`AUTO_REPLY_DAILY_LIMIT`), at most **10 emails a day** handled from one sender, and **100 emails a day** in total (`INBOUND_DAILY_LIMIT`).
- **Resend's free plan allows 100 emails a day, sent and received together.** So the inbox stops answering and forwarding at **60**, which leaves room for your own replies from the dashboard. Enquiries are still saved there. Resend won't open an email that arrives after the 100 are used up, so if hello@ ever gets that busy, move to a paid plan.
- **Unconfirmed senders:** anyone can put someone else's address on an email. If the mail checks (SPF, DKIM, DMARC) can't confirm the sender, it's saved and forwarded with a warning, but not answered.
- **Off switch:** Enquiries > **Prices & auto-replies** > untick "When someone emails hello@…". Emails are still logged and forwarded.

## Cost

One `gpt-5.4-nano` call per new email, roughly a tenth of a penny each.
