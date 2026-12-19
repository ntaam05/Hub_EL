class QuizQuestionEntity {
  final String id;
  final String questionText;
  final String optionA;
  final String optionB;
  final String optionC;
  final String optionD;
  final String correctAnswer;
  final String explanation;
  final int? difficultyLevel;

  const QuizQuestionEntity({
    this.id = '',
    required this.questionText,
    required this.optionA,
    required this.optionB,
    required this.optionC,
    required this.optionD,
    this.correctAnswer = '',
    this.explanation = '',
    this.difficultyLevel,
  });

  QuizQuestionEntity copyWith({
    String? id,
    String? questionText,
    String? optionA,
    String? optionB,
    String? optionC,
    String? optionD,
    String? correctAnswer,
    String? explanation,
    int? difficultyLevel,
  }) {
    return QuizQuestionEntity(
      id: id ?? this.id,
      questionText: questionText ?? this.questionText,
      optionA: optionA ?? this.optionA,
      optionB: optionB ?? this.optionB,
      optionC: optionC ?? this.optionC,
      optionD: optionD ?? this.optionD,
      correctAnswer: correctAnswer ?? this.correctAnswer,
      explanation: explanation ?? this.explanation,
      difficultyLevel: difficultyLevel ?? this.difficultyLevel,
    );
  }

  String getOption(String opt) {
    switch (opt.toUpperCase()) {
      case 'A':
        return optionA;
      case 'B':
        return optionB;
      case 'C':
        return optionC;
      case 'D':
        return optionD;
      default:
        return '';
    }
  }
}

class QuizGeneratedEntity {
  final String sessionId;
  final String videoId;
  final int questionCount;
  final int difficultyLevel;
  final List<QuizQuestionEntity> questions;

  const QuizGeneratedEntity({
    this.sessionId = '',
    required this.videoId,
    required this.questionCount,
    this.difficultyLevel = 2,
    required this.questions,
  });
}

class QuizAnswerFeedbackEntity {
  final String sessionId;
  final String questionId;
  final String selectedOption;
  final bool isCorrect;
  final String correctAnswer;
  final String explanation;
  final int nextDifficulty;

  const QuizAnswerFeedbackEntity({
    required this.sessionId,
    required this.questionId,
    required this.selectedOption,
    required this.isCorrect,
    required this.correctAnswer,
    required this.explanation,
    this.nextDifficulty = 2,
  });
}
