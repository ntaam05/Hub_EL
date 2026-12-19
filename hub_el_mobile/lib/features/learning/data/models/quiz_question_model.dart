import '../../domain/entities/quiz_question_entity.dart';

class QuizQuestionModel extends QuizQuestionEntity {
  const QuizQuestionModel({
    super.id = '',
    required super.questionText,
    required super.optionA,
    required super.optionB,
    required super.optionC,
    required super.optionD,
    super.correctAnswer = '',
    super.explanation = '',
    super.difficultyLevel,
  });

  factory QuizQuestionModel.fromJson(Map<String, dynamic> json, {int? difficultyLevel}) {
    final parsedDiff = json['difficultyLevel'] is num
        ? (json['difficultyLevel'] as num).toInt()
        : difficultyLevel;

    return QuizQuestionModel(
      id: (json['id'] ?? '').toString(),
      questionText: (json['questionText'] ?? json['question'] ?? '').toString(),
      optionA: (json['optionA'] ?? json['A'] ?? '').toString(),
      optionB: (json['optionB'] ?? json['B'] ?? '').toString(),
      optionC: (json['optionC'] ?? json['C'] ?? '').toString(),
      optionD: (json['optionD'] ?? json['D'] ?? '').toString(),
      correctAnswer: (json['correctAnswer'] ?? json['answer'] ?? '').toString().toUpperCase().trim(),
      explanation: (json['explanation'] ?? json['explain'] ?? '').toString(),
      difficultyLevel: parsedDiff,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      if (id.isNotEmpty) 'id': id,
      'questionText': questionText,
      'optionA': optionA,
      'optionB': optionB,
      'optionC': optionC,
      'optionD': optionD,
      if (correctAnswer.isNotEmpty) 'correctAnswer': correctAnswer,
      if (explanation.isNotEmpty) 'explanation': explanation,
    };
  }
}

class QuizGeneratedModel extends QuizGeneratedEntity {
  const QuizGeneratedModel({
    super.sessionId = '',
    required super.videoId,
    required super.questionCount,
    super.difficultyLevel = 2,
    required super.questions,
  });

  factory QuizGeneratedModel.fromJson(Map<String, dynamic> json) {
    final map = json['data'] is Map<String, dynamic>
        ? json['data'] as Map<String, dynamic>
        : json;
    final rawQuestions = map['questions'] ?? (map['data'] is List ? map['data'] : []);
    final List<QuizQuestionModel> parsedQuestions = [];

    if (rawQuestions is List) {
      for (final item in rawQuestions) {
        if (item is Map<String, dynamic>) {
          parsedQuestions.add(QuizQuestionModel.fromJson(item));
        }
      }
    }

    return QuizGeneratedModel(
      sessionId: (map['sessionId'] ?? '').toString(),
      videoId: (map['videoId'] ?? '').toString(),
      questionCount: map['questionCount'] is int
          ? map['questionCount'] as int
          : parsedQuestions.length,
      difficultyLevel: map['difficultyLevel'] is num
          ? (map['difficultyLevel'] as num).toInt()
          : 2,
      questions: parsedQuestions,
    );
  }
}

class QuizAnswerFeedbackModel extends QuizAnswerFeedbackEntity {
  const QuizAnswerFeedbackModel({
    required super.sessionId,
    required super.questionId,
    required super.selectedOption,
    required super.isCorrect,
    required super.correctAnswer,
    required super.explanation,
    super.nextDifficulty = 2,
  });

  factory QuizAnswerFeedbackModel.fromJson(Map<String, dynamic> json) {
    final map = json['data'] is Map<String, dynamic>
        ? json['data'] as Map<String, dynamic>
        : json;

    return QuizAnswerFeedbackModel(
      sessionId: (map['sessionId'] ?? '').toString(),
      questionId: (map['questionId'] ?? '').toString(),
      selectedOption: (map['selectedOption'] ?? '').toString().toUpperCase().trim(),
      isCorrect: map['isCorrect'] == true,
      correctAnswer: (map['correctAnswer'] ?? '').toString().toUpperCase().trim(),
      explanation: (map['explanation'] ?? '').toString(),
      nextDifficulty: map['nextDifficulty'] is num
          ? (map['nextDifficulty'] as num).toInt()
          : 2,
    );
  }
}
