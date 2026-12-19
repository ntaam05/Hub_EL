import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hub_el_mobile/core/network/api_result.dart';
import 'package:hub_el_mobile/features/profile/domain/entities/user_profile_entity.dart';
import 'package:hub_el_mobile/features/profile/presentation/widgets/edit_profile_dialog.dart';

void main() {
  const baseProfile = UserProfileEntity(
    id: 'u-1',
    fullName: 'Tester',
    username: 'tester',
    email: 'tester@hubel.test',
    interests: ['Python'],
  );

  testWidgets('EditProfileDialog loads dynamic InterestTags, shows loading, toggles and saves', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);

    final completer = Completer<ApiResult<List<String>>>();
    UpdateProfileRequest? savedRequest;

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: EditProfileDialog(
            profile: baseProfile,
            loadInterestTags: () => completer.future,
            onSave: (req) async {
              savedRequest = req;
              return true;
            },
          ),
        ),
      ),
    );

    // Loading state
    expect(find.text('Đang tải danh mục sở thích...'), findsOneWidget);

    // Resolve API response with dynamic tags
    completer.complete(const ApiSuccess<List<String>>(['Rust', 'GraphQL', 'Python']));
    await tester.pumpAndSettle();

    expect(find.text('Đang tải danh mục sở thích...'), findsNothing);
    expect(find.text('Rust'), findsOneWidget);
    expect(find.text('GraphQL'), findsOneWidget);
    expect(find.text('Python'), findsOneWidget);

    // Select 'Rust' (keeps existing 'Python')
    await tester.tap(find.text('Rust'));
    await tester.pump();
    expect(find.text('Lưu thay đổi (2)'), findsOneWidget);

    await tester.tap(find.text('Lưu thay đổi (2)'));
    await tester.pumpAndSettle();

    expect(savedRequest, isNotNull);
    expect(savedRequest!.interests, containsAll(['Python', 'Rust']));
  });

  testWidgets('EditProfileDialog shows fallback tags and retry button on API failure', (tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);

    bool shouldFail = true;

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: EditProfileDialog(
            profile: baseProfile,
            loadInterestTags: () async {
              if (shouldFail) {
                return const ApiFailure<List<String>>(message: 'Lỗi kết nối.');
              }
              return const ApiSuccess<List<String>>(['Kotlin Multiplatform', 'Python']);
            },
            onSave: (_) async => true,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Error banner & fallback chip visible
    expect(find.text('Thử lại'), findsOneWidget);
    expect(find.text('Flutter'), findsNothing);
    expect(find.text('Next.js'), findsOneWidget);

    // Retry succeeds -> updates list to dynamic server tags
    shouldFail = false;
    await tester.tap(find.text('Thử lại'));
    await tester.pumpAndSettle();

    expect(find.text('Thử lại'), findsNothing);
    expect(find.text('Kotlin Multiplatform'), findsOneWidget);
    expect(find.text('Python'), findsOneWidget);
  });
}
