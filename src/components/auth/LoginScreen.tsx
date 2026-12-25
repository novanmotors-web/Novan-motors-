import React from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { t } from '../../i18n/translations.ts';
import { ThreeDLogin } from '../3d/ThreeDLogin.tsx';

export const LoginScreen: React.FC = () => {
  const {
    firebaseUser,
    loadingSession,
    authError,
    language,
    setLanguage,
    loginWithGoogle,
    loginWithCredentials,
    requestPasswordReset,
    logout,
  } = useAuth();

  return (
    <ThreeDLogin
      title={t(language, 'appTitle')}
      subtitle={t(language, 'appSubtitle')}
      signInTitle={t(language, 'signInTitle')}
      signInSubtitle={t(language, 'signInSubtitle')}
      googleLabel={t(language, 'signInWithGoogle')}
      language={language}
      onChangeLanguage={(lang) => void setLanguage(lang)}
      loading={loadingSession}
      error={authError}
      signedInUserEmail={firebaseUser?.email}
      onGoogleLogin={loginWithGoogle}
      onCredentialLogin={loginWithCredentials}
      onForgotPassword={requestPasswordReset}
      onLogout={logout}
    />
  );
};
