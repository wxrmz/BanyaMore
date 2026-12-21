import { BUSINESS } from '#finance-business';
import type { ArticleRule } from './businessProfile.ts';

export type { ArticleRule, CommentRule, FinancePayment, MappingStatus } from './businessProfile.ts';

export const DEFAULT_ARTICLE_RULES: Readonly<Record<string, ArticleRule>> = BUSINESS.articles;
