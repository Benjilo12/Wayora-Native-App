import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import React, { useState } from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import type { RootStackParamList } from "../navigation/RootNavigation";
import GoogleSignIn from "../components/GoogleSignIn";
import { useSignIn } from "@clerk/expo";

// Paste your ImageKit link here after uploading the image
const BACKGROUND_URL =
  "https://ik.imagekit.io/benjiblog/Wayora%20Ghana%20Travel%20Splash%20Screen.png";

// Moves the form down from the exact middle (in pixels). 0 = centered.
// A positive number pushes it down, a negative number pushes it up.
const FORM_OFFSET_Y = 0;

const SignInScreen = () => {
  const { signIn } = useSignIn();
  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [pendingCode, setPendingCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList, "SignIn">>();

  // Finishes the sign-in once Clerk says it is complete
  const finishSignIn = async () => {
    const { error: finalizeError } = await signIn.finalize();
    if (finalizeError) {
      setError(finalizeError.message);
    }
  };

  const onSignInPress = async () => {
    setError("");
    setLoading(true);
    try {
      const { error: signInError } = await signIn.password({
        identifier: emailAddress,
        password,
      });
      if (signInError) {
        setError(signInError.message);
        return;
      }

      if (signIn.status === "complete") {
        await finishSignIn();
        return;
      }

      // New device (Device Trust) or two-step verification: Clerk wants an email code
      if (
        signIn.status === "needs_client_trust" ||
        signIn.status === "needs_second_factor"
      ) {
        const emailCodeFactor = signIn.supportedSecondFactors?.find(
          (factor: any) => factor.strategy === "email_code",
        );

        if (emailCodeFactor) {
          const { error: sendError } = await signIn.mfa.sendEmailCode();
          if (sendError) {
            setError(sendError.message);
            return;
          }
          setCode("");
          setPendingCode(true);
          return;
        }
      }

      setError(
        `Sign-in needs a verification step this app doesn't support yet (${signIn.status}).`,
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to sign in. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  const onVerifyPress = async () => {
    setError("");
    setLoading(true);
    try {
      const { error: verifyError } = await signIn.mfa.verifyEmailCode({
        code: code.trim(),
      });
      if (verifyError) {
        setError(verifyError.message);
        return;
      }

      if (signIn.status === "complete") {
        await finishSignIn();
        return;
      }

      setError("The code was accepted, but sign-in is still not complete.");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to verify the code. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  const onResendPress = async () => {
    setError("");
    try {
      const { error: sendError } = await signIn.mfa.sendEmailCode();
      if (sendError) {
        setError(sendError.message);
      }
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Unable to resend the code.",
      );
    }
  };

  const onStartOverPress = async () => {
    setError("");
    setCode("");
    setPendingCode(false);
    try {
      await signIn.reset();
    } catch (error) {
      console.log("Error resetting sign-in", error);
    }
  };

  return (
    <View style={styles.container}>
      <Image
        source={{ uri: BACKGROUND_URL }}
        resizeMode="cover"
        style={styles.background}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.card, { top: FORM_OFFSET_Y }]}>
            {pendingCode ? (
              <>
                <Text style={styles.title}>Verify your account</Text>
                <Text style={styles.subtitle}>
                  We sent a code to {emailAddress}. Enter it to finish signing
                  in.
                </Text>

                <TextInput
                  autoCapitalize="none"
                  keyboardType="number-pad"
                  placeholder="Enter verification code"
                  placeholderTextColor="#9CA3AF"
                  onChangeText={setCode}
                  value={code}
                  style={styles.input}
                />

                {error ? <Text style={styles.error}>{error}</Text> : null}

                <TouchableOpacity
                  onPress={onVerifyPress}
                  disabled={loading || !code.trim()}
                  style={[
                    styles.button,
                    (loading || !code.trim()) && styles.buttonDisabled,
                  ]}
                >
                  <Text style={styles.buttonText}>Verify</Text>
                </TouchableOpacity>

                <View style={styles.linkContainer}>
                  <TouchableOpacity onPress={onResendPress}>
                    <Text style={[styles.linkText, styles.linkAccent]}>
                      I need a new code
                    </Text>
                  </TouchableOpacity>
                  <Text style={styles.linkText}>·</Text>
                  <TouchableOpacity onPress={onStartOverPress}>
                    <Text style={[styles.linkText, styles.linkAccent]}>
                      Start over
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.title}>Sign In</Text>

                <TextInput
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="Enter Email"
                  placeholderTextColor="#9CA3AF"
                  onChangeText={setEmailAddress}
                  value={emailAddress}
                  style={styles.input}
                />

                <View style={styles.passwordRow}>
                  <TextInput
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.passwordInput}
                    placeholder="Enter Password"
                    placeholderTextColor="#9CA3AF"
                    onChangeText={setPassword}
                    value={password}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword((prev) => !prev)}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showPassword ? "Hide password" : "Show password"
                    }
                  >
                    <Ionicons
                      name={showPassword ? "eye-off-outline" : "eye-outline"}
                      size={22}
                      color="#6B7280"
                    />
                  </TouchableOpacity>
                </View>

                {error ? <Text style={styles.error}>{error}</Text> : null}

                <TouchableOpacity
                  onPress={onSignInPress}
                  disabled={loading}
                  style={[styles.button, loading && styles.buttonDisabled]}
                >
                  <Text style={styles.buttonText}>Continue</Text>
                </TouchableOpacity>

                <View style={styles.linkContainer}>
                  <Text style={styles.linkText}>Don't have an account?</Text>
                  <TouchableOpacity
                    onPress={() => navigation.navigate("Signup")}
                  >
                    <Text style={[styles.linkText, styles.linkAccent]}>
                      Sign Up
                    </Text>
                  </TouchableOpacity>
                </View>
                <GoogleSignIn />
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

export default SignInScreen;

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  container: {
    flex: 1,
    // Shown while the image loads (or if the phone is offline)
    backgroundColor: "#0A9A76",
  },
  background: {
    ...StyleSheet.absoluteFill,
    width: "100%",
    height: "100%",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingVertical: 28,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    marginBottom: 12,
    color: "#111827",
  },
  subtitle: {
    fontSize: 14,
    color: "#4B5563",
    marginBottom: 8,
  },
  input: {
    padding: 14,
    marginVertical: 6,
    backgroundColor: "#F3F4F6",
    borderRadius: 12,
    fontSize: 15,
    color: "#111827",
  },
  passwordRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 6,
    paddingRight: 14,
    backgroundColor: "#F3F4F6",
    borderRadius: 12,
  },
  passwordInput: {
    flex: 1,
    padding: 14,
    fontSize: 15,
    color: "#111827",
  },
  button: {
    backgroundColor: "#FF5722",
    padding: 14,
    borderRadius: 12,
    alignItems: "center",
    marginTop: 12,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "bold",
  },
  linkContainer: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 18,
    gap: 6,
  },
  linkText: {
    fontSize: 15,
    color: "#4B5563",
  },
  linkAccent: {
    color: "#FF5722",
    fontWeight: "600",
  },
  error: {
    color: "red",
    marginTop: 4,
    marginBottom: 4,
  },
});
