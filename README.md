# Google Play and App Store review triage

Which 1- and 2-star reviews still have a blank developer reply? Use a CSV to build a short queue for your next support shift. The notebook also counts duplicates and shows the time span behind the ratings.

**[Open in Google Colab](https://colab.research.google.com/github/buddymakerslab/app-review-triage/blob/main/triage.ipynb)** · [Read the notebook on GitHub](triage.ipynb)

## Just need the reviews?

[App Store reviews to CSV](https://buddymakerslab.github.io/app-review-triage/) runs in your browser and needs no account. It stops at the newest 500 per country, because Apple's public feed does. The code is `index.html`, `app.js` and `reviews.js` in this repo. Its CSV has no `replyText` column, so the notebook below won't read it as is.

## Try the demo

Run the first two code cells. No API key or install is needed in Colab. The five fictional records include a repeat ID and an invalid rating. Expect three valid reviews, two low ratings and one item to check:

```text
1 | 101 | Crashes on login, even after restart
```

## Get a US sample

| Source | Preselected app | Start here |
| --- | --- | --- |
| Google Play | WhatsApp, English (US) | [Export up to 20 Android reviews](https://apify.com/buddy4u/google-play-reviews-scraper/examples/export-20-google-play-reviews-to-csv) |
| Apple App Store | Spotify, US storefront | [Export up to 20 iOS reviews](https://apify.com/buddy4u/app-store-reviews-scraper/examples/export-20-apple-app-store-reviews-to-csv) |

Buddy Makers Lab maintains the two optional Apify tasks. They require an Apify account and usage may incur charges. The demo works without either task.

1. Select **Try for free** and check the app, country and review limit. Click **Start**.
2. Open the dataset and select **Export → CSV**. Keep the original column names.
3. In the last notebook cell, change `use_csv` to `True`, run the cell and choose one file.

For a like-for-like Spotify check, change the Android app to `com.spotify.music`. Run the notebook separately for each store. Compare the timestamps first. Twenty reviews can cover different periods even for the same app.

## Bring your own file

Use UTF-8 and one app, store and country per file. Required headers:

```csv
appId,reviewId,rating,reviewedAt,text,replyText
```

- Keep IDs as strings. The first valid row wins for each app and review ID. Put newer snapshots first.
- Use whole stars from 1 to 5 and timestamps with time zones. Invalid ratings are skipped. Unzoned dates stay out of the time range.
- Check the store before replying. An empty reply field can mean the source did not include a reply.
- Colab uploads the selected file to your runtime. For private data, use local Jupyter with Python 3.10+ instead. Clear output before sharing.

## Feedback

[Open an issue](https://github.com/buddymakerslab/app-review-triage/issues) with the store, whether you got a CSV and the step that was unclear. Please omit review text, account details, private files and credentials.
