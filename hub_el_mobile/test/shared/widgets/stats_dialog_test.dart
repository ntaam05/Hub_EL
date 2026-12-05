import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hub_el_mobile/features/authentication/domain/entities/user_entity.dart';
import 'package:hub_el_mobile/shared/widgets/stats_dialog.dart';

void main() {
  group('ISS-17: StatsDialog Accuracy Tests', () {
    test('calculateQuizAccuracy computes correct percentage without x5 distortion', () {
      expect(
        StatsDialog.calculateQuizAccuracy({
          'correctQuizAnswers': 8,
          'totalQuizAttempts': 10,
        }),
        equals(80),
      );
      expect(
        StatsDialog.calculateQuizAccuracy({
          'correctQuizAnswers': 0,
          'totalQuizAttempts': 0,
        }),
        equals(0),
      );
    });

    testWidgets('StatsDialog renders 80% accuracy for 8 correct out of 10 attempts',
        (tester) async {
      const dummyUser = UserEntity(
        id: 'u-stats',
        email: 'stats@example.com',
        name: 'Learner',
        level: 4,
        xp: 200,
      );

      final initialData = {
        'user': {
          'currentStreak': 3,
          'highestStreak': 7,
          'level': 4,
          'xp': 200,
          'freeCoins': 150,
          'aiTokens': 10,
          'isPro': false,
          'stats': {
            'totalStudySeconds': 3600,
            'totalVideoWatched': 5,
            'correctQuizAnswers': 8,
            'totalQuizAttempts': 10,
            'learnedWordsCount': 25,
            'totalGachaPulls': 2,
            'totalCoinsSpent': 100,
            'totalAiEnergySpent': 20,
          },
          'inventory': <dynamic>[],
          'achievements': <dynamic>[],
        },
        'recentQuizzes': <dynamic>[],
        'totalAchievements': 64,
        'totalCards': 50,
        'uniqueCardsOwned': 4,
        'totalFriends': 2,
        'totalSpent': 0,
      };

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: StatsDialog(
              user: dummyUser,
              initialData: initialData,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('80%'), findsOneWidget);
      expect(find.text('16%'), findsNothing);
      expect(find.text('8 / 10 câu đúng'), findsOneWidget);
    });
  });
}
