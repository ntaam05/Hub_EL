import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { recordQuizSessionLearning } from "@/services/adaptive/quiz-session-learning.service";

const LETTERS = ["A", "B", "C", "D"] as const;

function extractYoutubeId(url: string): string {
  const m = url.match(/(?:v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : url.trim();
}

async function main() {
  const attempts = await prisma.quizAttempt.findMany({
    orderBy: { createdAt: "asc" },
    include: {
      video: { select: { youtubeUrl: true, title: true } },
    },
  });

  console.log(`Found ${attempts.length} QuizAttempt records to check.`);
  let recorded = 0;
  let skipped = 0;

  for (const attempt of attempts) {
    if (!attempt.questionsData || !attempt.video?.youtubeUrl) {
      skipped++;
      continue;
    }

    let rawQuestions: any[];
    try {
      const parsed = JSON.parse(attempt.questionsData);
      rawQuestions = Array.isArray(parsed) ? parsed : [];
    } catch {
      skipped++;
      continue;
    }

    if (rawQuestions.length === 0) {
      skipped++;
      continue;
    }

    const questions = rawQuestions
      .map((q, idx) => {
        const id = String(q?.id ?? `legacy-${attempt.id}-${idx}`);
        const questionText = String(q?.questionText ?? q?.question ?? "").trim();
        const optionA = String(q?.optionA ?? q?.options?.[0] ?? "").trim();
        const optionB = String(q?.optionB ?? q?.options?.[1] ?? "").trim();
        const optionC = String(q?.optionC ?? q?.options?.[2] ?? "").trim();
        const optionD = String(q?.optionD ?? q?.options?.[3] ?? "").trim();
        const rawCorrect = String(q?.correctAnswer ?? "").trim().toUpperCase();
        const correctAnswer = LETTERS.includes(rawCorrect as (typeof LETTERS)[number])
          ? rawCorrect
          : typeof q?.correctIndex === "number" && LETTERS[q.correctIndex]
            ? LETTERS[q.correctIndex]
            : "";

        if (!questionText || !optionA || !optionB || !optionC || !optionD || !correctAnswer) {
          return null;
        }
        return {
          id,
          questionText,
          optionA,
          optionB,
          optionC,
          optionD,
          correctAnswer,
          explanation: typeof q?.explanation === "string" ? q.explanation : null,
          difficultyLevel: typeof q?.difficultyLevel === "number" ? q.difficultyLevel : 3,
          topic: typeof q?.topic === "string" ? q.topic : undefined,
        };
      })
      .filter((q): q is NonNullable<typeof q> => q !== null);

    if (questions.length === 0) {
      skipped++;
      continue;
    }

    // Reconstruct per-question correctness if individual user answers were not stored
    const correctTarget = Math.max(0, Math.min(questions.length, attempt.correctCount || 0));
    const verifiedAnswers = questions.map((q, idx) => {
      const explicitOpt = String(rawQuestions[idx]?.selectedOption ?? rawQuestions[idx]?.userAnswer ?? "")
        .trim()
        .toUpperCase();
      if (LETTERS.includes(explicitOpt as (typeof LETTERS)[number])) {
        return {
          questionId: q.id,
          selectedOption: explicitOpt,
          answeredAt: attempt.createdAt.toISOString(),
        };
      }
      const isCorrect = idx < correctTarget;
      const wrongOpt = LETTERS.find((l) => l !== q.correctAnswer) ?? "A";
      return {
        questionId: q.id,
        selectedOption: isCorrect ? q.correctAnswer : wrongOpt,
        answeredAt: attempt.createdAt.toISOString(),
      };
    });

    const res = await recordQuizSessionLearning({
      userId: attempt.userId,
      sessionId: `backfill-attempt-${attempt.id}`,
      youtubeVideoId: extractYoutubeId(attempt.video.youtubeUrl),
      questions,
      verifiedAnswers,
      defaultDifficulty: 3,
    });

    if (res.status === "RECORDED") {
      recorded++;
      console.log(`  [+] Attempt #${attempt.id} (${attempt.video.title}): recorded ${res.recorded} events`);
    } else {
      skipped++;
      console.log(`  [-] Attempt #${attempt.id}: ${res.status}`);
    }
  }

  console.log(`Done. Recorded: ${recorded}, Skipped/AlreadyRecorded: ${skipped}`);
}

main()
  .catch((err) => {
    console.error("Backfill error:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
