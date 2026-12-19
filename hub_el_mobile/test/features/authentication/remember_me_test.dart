import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:hub_el_mobile/core/network/api_result.dart';
import 'package:hub_el_mobile/core/storage/remember_me_storage_service.dart';
import 'package:hub_el_mobile/features/authentication/domain/entities/user_entity.dart';
import 'package:hub_el_mobile/features/authentication/domain/repositories/auth_repository.dart';
import 'package:hub_el_mobile/features/authentication/domain/usecases/check_auth_status_usecase.dart';
import 'package:hub_el_mobile/features/authentication/domain/usecases/forgot_password_usecase.dart';
import 'package:hub_el_mobile/features/authentication/domain/usecases/google_sign_in_usecase.dart';
import 'package:hub_el_mobile/features/authentication/domain/usecases/login_usecase.dart';
import 'package:hub_el_mobile/features/authentication/domain/usecases/logout_usecase.dart';
import 'package:hub_el_mobile/features/authentication/domain/usecases/register_usecase.dart';
import 'package:hub_el_mobile/features/authentication/domain/usecases/verify_reset_password_usecase.dart';
import 'package:hub_el_mobile/features/authentication/presentation/bloc/auth_bloc.dart';
import 'package:hub_el_mobile/features/authentication/presentation/bloc/auth_event.dart';
import 'package:hub_el_mobile/features/authentication/presentation/bloc/auth_state.dart';
import 'package:hub_el_mobile/features/authentication/presentation/screens/login_screen.dart';

class InMemoryRememberMeStorage implements IRememberMeStorage {
  String? storedEmail;
  bool rememberMeEnabled = false;

  @override
  Future<void> clearRememberedEmail() async {
    storedEmail = null;
  }

  @override
  Future<String?> getRememberedEmail() async => storedEmail;

  @override
  Future<void> saveRememberedEmail(String email) async {
    final trimmed = email.trim();
    if (trimmed.isNotEmpty) storedEmail = trimmed;
  }

  @override
  Future<void> setRememberMeEnabled(bool enabled) async {
    rememberMeEnabled = enabled;
  }

  @override
  Future<bool> isRememberMeEnabled() async => rememberMeEnabled;
}

class FakeAuthRepoForRememberMe implements IAuthRepository {
  bool shouldFail = false;

  @override
  Future<ApiResult<UserEntity>> login({
    required String email,
    required String password,
  }) async {
    if (shouldFail) {
      return const ApiFailure<UserEntity>(message: 'Sai mật khẩu', statusCode: 401);
    }
    return ApiSuccess<UserEntity>(UserEntity(id: 'u1', email: email, name: 'Test User'));
  }

  @override
  Future<ApiResult<void>> logout() async => const ApiSuccess<void>(null);

  @override
  Future<ApiResult<UserEntity>> getCurrentUser() async =>
      const ApiFailure<UserEntity>(message: 'Unauthenticated', statusCode: 401);

  @override
  Future<bool> isAuthenticated() async => false;

  @override
  Future<ApiResult<UserEntity>> register({
    required String email,
    required String password,
    required String name,
    String? code,
  }) async =>
      throw UnimplementedError();

  @override
  Future<ApiResult<void>> sendRegisterOtp({required String email}) async =>
      throw UnimplementedError();

  @override
  Future<ApiResult<UserEntity>> googleSignIn({required String idToken}) async =>
      throw UnimplementedError();

  @override
  Future<ApiResult<void>> forgotPassword({required String email}) async =>
      throw UnimplementedError();

  @override
  Future<ApiResult<void>> verifyResetPassword({
    required String email,
    required String code,
    required String newPassword,
  }) async =>
      throw UnimplementedError();
}

class DummyGoogleSignIn extends Fake implements GoogleSignIn {
  @override
  Future<GoogleSignInAccount?> signOut() async => null;
}

AuthBloc _createBloc(FakeAuthRepoForRememberMe repo, IRememberMeStorage storage) {
  return AuthBloc(
    loginUseCase: LoginUseCase(repo),
    registerUseCase: RegisterUseCase(repo),
    checkAuthStatusUseCase: CheckAuthStatusUseCase(repo),
    logoutUseCase: LogoutUseCase(repo),
    forgotPasswordUseCase: ForgotPasswordUseCase(repo),
    verifyResetPasswordUseCase: VerifyResetPasswordUseCase(repo),
    googleSignInUseCase: GoogleSignInUseCase(repo),
    googleSignIn: DummyGoogleSignIn(),
    rememberMeStorage: storage,
  );
}

void main() {
  group('Remember Me Storage & AuthBloc', () {
    test('saves trimmed email on login when rememberMe is true and keeps no password', () async {
      final repo = FakeAuthRepoForRememberMe();
      final storage = InMemoryRememberMeStorage();
      final bloc = _createBloc(repo, storage);

      bloc.add(const AuthLoginSubmitted(
        email: '  student@hubel.edu.vn  ',
        password: 'SecretPassword123',
        rememberMe: true,
      ));
      await Future.delayed(const Duration(milliseconds: 50));

      expect(bloc.state, isA<Authenticated>());
      expect(await storage.getRememberedEmail(), 'student@hubel.edu.vn');

      // Logout does not erase remembered email when user opted in
      bloc.add(const AuthLogoutRequested());
      await Future.delayed(const Duration(milliseconds: 50));
      expect(await storage.getRememberedEmail(), 'student@hubel.edu.vn');
      await bloc.close();
    });

    test('clears previous remembered email when rememberMe is false', () async {
      final repo = FakeAuthRepoForRememberMe();
      final storage = InMemoryRememberMeStorage()..storedEmail = 'old@hubel.edu.vn';
      final bloc = _createBloc(repo, storage);

      bloc.add(const AuthLoginSubmitted(
        email: 'new@hubel.edu.vn',
        password: 'SecretPassword123',
        rememberMe: false,
      ));
      await Future.delayed(const Duration(milliseconds: 50));

      expect(bloc.state, isA<Authenticated>());
      expect(await storage.getRememberedEmail(), isNull);
      await bloc.close();
    });
  });

  group('LoginScreen Remember Me UI', () {
    testWidgets('prefills remembered email, keeps password blank, and clears on uncheck', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      final repo = FakeAuthRepoForRememberMe();
      final storage = InMemoryRememberMeStorage()..storedEmail = 'saved@hubel.test';
      final bloc = _createBloc(repo, storage);
      addTearDown(bloc.close);

      await tester.pumpWidget(
        MaterialApp(
          home: BlocProvider<AuthBloc>.value(
            value: bloc,
            child: LoginScreen(rememberMeStorage: storage),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(find.text('saved@hubel.test'), findsOneWidget);
      final checkbox = tester.widget<Checkbox>(find.byType(Checkbox));
      expect(checkbox.value, true);

      // Uncheck Remember Me -> clears stored email
      await tester.tap(find.byType(Checkbox));
      await tester.pump();
      expect(await storage.getRememberedEmail(), isNull);
      final uncheckedBox = tester.widget<Checkbox>(find.byType(Checkbox));
      expect(uncheckedBox.value, false);
    });
  });
}
