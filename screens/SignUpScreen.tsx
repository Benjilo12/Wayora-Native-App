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
import { useSignUp } from "@clerk/expo";
import type { RootStackParamList } from "../navigation/RootNavigation";

// Use the same ImageKit link as the Sign In screen
const BACKGROUND_URL =
  "https://ik.imagekit.io/benjiblog/Wayora%20Ghana%20Travel%20Splash%20Screen.png";

// Moves the form down from the exact middle (in pixels). 0 = centered.
// A positive number pushes it down, a negative number pushes it up.
const FORM_OFFSET_Y = 0;

const SignUpScreen = () => {
  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [pendingVerification, setPendingVerification] = useState(false);
  const { signUp } = useSignUp();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList, "Signup">>();

  const onSignUpPress = async () => {
    setError("");
    try {
      const { error: createError } = await signUp.create({
        emailAddress,
        password,
      });
      if (createError) {
        setError(createError.message);
        return;
      }

      const { error: verificationError } =
        await signUp.verifications.sendEmailCode();
      if (verificationError) {
        setError(verificationError.message);
        return;
      }
      setPendingVerification(true);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to start sign-up. Please try again.",
      );
    }
  };

  const onVerifyPress = async () => {
    setError("");
    try {
      const { error: verificationError } =
        await signUp.verifications.verifyEmailCode({ code });
      if (verificationError) {
        setError(verificationError.message);
        return;
      }

      const { error: finalizeError } = await signUp.finalize();
      if (finalizeError) {
        setError(finalizeError.message);
        return;
      }
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Unable to verify your email. Please try again.",
      );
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
            <Text style={styles.title}>Sign Up</Text>

            {pendingVerification ? (
              <TextInput
                autoCapitalize="none"
                keyboardType="number-pad"
                placeholder="Enter verification code"
                placeholderTextColor="#9CA3AF"
                onChangeText={setCode}
                value={code}
                style={styles.input}
              />
            ) : (
              <>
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
              </>
            )}

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <TouchableOpacity
              style={styles.button}
              onPress={pendingVerification ? onVerifyPress : onSignUpPress}
            >
              <Text style={styles.buttonText}>
                {pendingVerification ? "Verify email" : "Continue"}
              </Text>
            </TouchableOpacity>

            {!pendingVerification && (
              <View style={styles.linkContainer}>
                <Text style={styles.linkText}>Already have an account?</Text>
                <TouchableOpacity onPress={() => navigation.navigate("SignIn")}>
                  <Text style={[styles.linkText, styles.linkAccent]}>
                    Sign In
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

export default SignUpScreen;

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
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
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
