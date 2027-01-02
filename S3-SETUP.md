# Storing photos and client files in your own S3

Once this is set up, files you add in the dashboard at dylanalcoy.com/admin go straight to your Amazon S3 bucket:

- **Gallery** photos and videos are saved in the bucket's public `gallery/` folder, and dylanalcoy.com (including the Prints page) shows them from there.
- **Delivery gallery** files on a project are saved in the private `clients/` folder: photos, videos, RAW files, PDFs, anything up to 5 GB each. The untouched originals are kept. The client opens them in the portal with their code, and downloads them one at a time or all together.

Until you finish these steps, everything keeps working as it does now with Supabase storage. Photos you've already uploaded stay where they are and keep showing.

About 10 minutes, done once.

## 1. Create the bucket in AWS

This uses a small template, so there are no permissions to set by hand. It makes a **new** bucket on purpose: the files in your `villagebarbers` bucket are public, so client files would not be private there. Nothing in that bucket is touched.

1. Download [`aws/s3-storage.yaml`](aws/s3-storage.yaml) from this repo (open it, then the **Download raw file** button).
2. Log in to **console.aws.amazon.com**. At the top right, set the region to **Europe (London) eu-west-2**.
3. Search for **CloudFormation** and open it. Click **Create stack**, then **With new resources (standard)**.
4. Choose **Choose an existing template**, then **Upload a template file**, and pick `s3-storage.yaml`. Click **Next**.
5. **Stack name:** `website-files`. Click **Next**.
6. Scroll down, tick **I acknowledge that this template may create IAM resources**, click **Next**, then **Submit**.
7. Wait until it says **CREATE_COMPLETE** (a minute or two), then open the **Outputs** tab. Keep it open: you need **Bucket**, **Region** and **User**.

## 2. Create an access key

This key can only add, open and delete files in the new bucket. It can't touch anything else in your AWS account.

1. In a new tab, search for **IAM** in AWS and open **Users**. Click the user whose name matches **User** from the Outputs tab.
2. Open the **Security credentials** tab. Under **Access keys**, click **Create access key**.
3. Choose **Other**, click **Next**, then **Create access key**.
4. Leave this page open for the next step. The secret key is only shown once.

Don't paste the keys into a chat, an email or GitHub. They only go in Supabase.

## 3. Give Supabase the four values

In **supabase.com**, open your project, then **Edge Functions > Secrets**, and add:

| Name | Value |
| --- | --- |
| `S3_BUCKET` | **Bucket** from the Outputs tab |
| `S3_REGION` | **Region** from the Outputs tab, e.g. `eu-west-2` |
| `S3_ACCESS_KEY_ID` | the **Access key** |
| `S3_SECRET_ACCESS_KEY` | the **Secret access key** |

Click **Save**. The `s3-files` function that uses them deploys itself from GitHub, like the chat does.

## 4. Test it

Open **dylanalcoy.com/admin** and refresh. The Gallery tab should say **New photos are saved to your S3 bucket**. Click **Test S3**. It uploads a tiny file to each folder, checks that gallery files are public and client files are private, and deletes them again. If something is wrong, it says what.

---

## What it costs

London prices, from AWS's own price list in December 2026:

- **Storage:** $0.024 per GB a month, so 100 GB is about $2.40 a month.
- **Downloads:** the first 100 GB a month is free (across your whole AWS account), then $0.09 per GB.
- **Uploads:** free, apart from a fraction of a penny per thousand files.

Set up an alert so a bill can't surprise you: in AWS search for **Budgets**, click **Create budget**, choose the **Monthly cost budget** template, and enter an amount and your email.

Delete a project once the client has their files, and its files are deleted from S3 too.

## Good to know

- **Links for clients last 12 hours.** The portal makes fresh ones each time it's opened, so the client's code keeps working. A download link someone copies out of the portal stops working within 12 hours.
- **Big deliveries** download as several zips of up to 1 GB each (250 MB on a phone), because the zip is made in the client's browser.
- **RAW, HEIC and some camera video** can't be shown in a browser. They appear as a named file or a video without a picture, and still download at full quality.
- **Changing the key:** create a new one in IAM, update the two key secrets in Supabase, click **Test S3**, then deactivate the old one.
- **A new website address:** the bucket only accepts uploads from the addresses under `AllowedOrigins` in the template. Add it there, then in CloudFormation open the stack, click **Update**, and upload the changed file. The function has the same list (`ALLOWED_ORIGINS`).
- **If uploads fail**, check **Supabase > Edge Functions > s3-files > Logs**.
