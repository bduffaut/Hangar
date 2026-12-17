# System Usability Scale

The System Usability Scale (SUS) is ten statements, each answered from 1 (strongly disagree) to 5
(strongly agree). It gives one score from 0 to 100. A score of 68 is average; the overhaul aims for
80 or more.

## How to run it

1. Find three to five people who have not used Hangar's dashboard before. One of them can be
   someone who has used it a lot, as a check.
2. Give each person the demo (`/tour` on the public site, or a test server) and these tasks, one at
   a time, without help:
   1. Deploy a repository from GitHub.
   2. Install Jellyfin.
   3. Find out why a deploy failed, and read its logs.
   4. Give an app a custom domain.
   5. Add a Windows PC as a computer and queue a job on it.
   6. Turn on nightly backups.
   7. Invite someone to the dashboard.
   8. Fix one problem the Security page shows.
3. Note for each task whether it was done, how long it took, and where they got stuck.
4. Right after the tasks, before any discussion, hand them the ten statements below.

## The statements

Answer each from 1 (strongly disagree) to 5 (strongly agree).

1. I think that I would like to use this dashboard often.
2. I found the dashboard unnecessarily complex.
3. I thought the dashboard was easy to use.
4. I think that I would need the help of a technical person to be able to use this dashboard.
5. I found the various functions in this dashboard were well integrated.
6. I thought there was too much inconsistency in this dashboard.
7. I would imagine that most people would learn to use this dashboard very quickly.
8. I found the dashboard very cumbersome to use.
9. I felt very confident using the dashboard.
10. I needed to learn a lot of things before I could get going with this dashboard.

## Scoring

For each person:

- Odd statements (1, 3, 5, 7, 9): subtract 1 from the answer.
- Even statements (2, 4, 6, 8, 10): subtract the answer from 5.
- Add the ten results and multiply by 2.5.

Average the people's scores. Record the date, the number of people, the score and the notes from
step 3 in plan.md under "UX overhaul", Measures.
