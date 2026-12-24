export type InterviewRound = 'screening' | 'l1' | 'l2' | 'l3' | 'f2f' | 'hr' | 'other'

export type InterviewStatus =
  | 'scheduled'
  | 'completed'
  | 'cleared'
  | 'rejected'
  | 'cancelled'
  | 'no_show'
  | 'pending_feedback'
