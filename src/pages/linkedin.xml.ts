import rss from "@astrojs/rss";
import type { APIRoute } from "astro";

import {
  buildState,
  feedPublicationDate,
  getPublishedPosts,
  site,
} from "../lib/content";
import {
  isWithinRecentYears,
  LINKEDIN_FEED_YEARS,
  linkedinFeedSummary,
} from "../lib/linkedin-feed";

const buildInstant = new Date(buildState.buildInstant);

export const GET: APIRoute = async (context) => {
  const posts = (await getPublishedPosts()).filter((post) =>
    isWithinRecentYears(
      post.data,
      buildInstant,
      LINKEDIN_FEED_YEARS,
      site.timeZone,
    ),
  );
  return rss({
    title: "Chris Titus Tech",
    description: "Recent articles from Chris Titus Tech (past year)",
    site: context.site!,
    customData: "<language>en-US</language>",
    items: posts.map((post) => ({
      title: post.data.title,
      description: linkedinFeedSummary(post),
      link: new URL(post.data.url, context.site).toString(),
      pubDate: feedPublicationDate(post),
    })),
  });
};
