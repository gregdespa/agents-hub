-- Rafraîchissement en direct des pages /leads, /stage, /social, /news, /library, /health et /agents.
alter publication supabase_realtime add table
  public.agents,
  public.leads,
  public.job_offers,
  public.social_posts,
  public.news_items,
  public.book_notes,
  public.workouts;

comment on column public.briefings.plan is
  'Plan structuré : {"priorities": ["…"], "blocks": [{"start":"09:00","end":"10:30","title":"…"}], '
  '"review_questions": [{"book_id":"…","question_id":"…","question":"…"}]}';
