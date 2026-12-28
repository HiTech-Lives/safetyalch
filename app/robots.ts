import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.APP_URL || 'https://safetyalchemist.com').replace(/\/$/, '');
  return {
    rules: [
      {
        userAgent: ['*', 'GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended'],
        allow: ['/', '/login', '/signup', '/portal', '/privacy', '/terms'],
        disallow: [
          '/api/',
          '/today',
          '/schedule',
          '/inspections',
          '/recommendations',
          '/members',
          '/team',
          '/forms',
          '/regulations',
          '/brand',
          '/billing',
          '/platform',
          '/settings/',
          '/work-queue',
          '/engagements',
          '/assignments',
          '/observations',
          '/timesheets',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}

