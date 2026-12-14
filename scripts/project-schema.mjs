import { z } from 'zod';

export const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64);
const repository = z.string().regex(/^[\w-]+\/[\w.-]+$/).max(150);
const relativePath = z.string().max(200).regex(/^[\w .-]+(?:\/[\w .-]+)*$/)
  .refine((value) => value.split('/').every((part) => part !== '.' && part !== '..' && part.trim()));
const status = z.enum(['in-development', 'published', 'maintained', 'archived']);
const editorial = z.strictObject({
  problem: z.string().max(2000),
  architecture: z.string().max(2000),
  outcome: z.string().max(2000),
});
const presentation = {
  featured: z.boolean().optional(),
  title: z.string().trim().min(1).max(80).optional(),
  slug,
  category: z.string().trim().min(1).max(50).optional(),
  status: status.optional(),
  description: z.string().trim().min(1).max(400).optional(),
  banner: relativePath.optional(),
  documentation: relativePath.optional(),
  screenshots: z.array(relativePath).max(4).optional(),
};

export const allowlistSchema = z.array(z.strictObject({
  ...presentation,
  repository,
  id: z.int().positive(),
  stack: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  editorial: editorial.optional(),
})).max(24).superRefine((entries, ctx) => {
  for (const key of ['id', 'slug', 'repository']) {
    if (new Set(entries.map((entry) => String(entry[key]).toLowerCase())).size !== entries.length) {
      ctx.addIssue({ code: 'custom', message: `Duplicate project ${key}` });
    }
  }
});

export const portfolioSchema = z.object({
  ...presentation,
  slug: slug.optional(),
  visible: z.boolean(),
});
