import {
  ActivityIndicator,
  Alert,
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
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native";
import { useUser } from "@clerk/expo";
import { HomeStackParamList } from "../navigation/HomeStack";
import { Ionicons } from "@expo/vector-icons";
import axios from "axios";
import { API_URL } from "../config/api";

// Paste a NEW Gemini key here (the old one was exposed). Keys inside an app can be extracted,
// so restrict it to the Gemini API in Google Cloud.
const GEMINI_API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY;

// Tried in order. If one is overloaded, the next one is used.
// Replace with current names from https://ai.google.dev/gemini-api/docs/models if you get a 404.
const GEMINI_MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest"];

const geminiUrl = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const suggestions = [
  "Best Places to eat in",
  "3 Day itinerary to",
  "Top Attractions in",
];

type Message = {
  from: "user" | "ai";
  text: string;
};

const AiChatScreen = () => {
  const route = useRoute<RouteProp<HomeStackParamList, "AIChat">>();
  const { location } = route?.params;
  const navigation = useNavigation();
  const { user } = useUser();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  const sendEmail = async (message: string) => {
    const email = user?.primaryEmailAddress?.emailAddress;
    if (!email) {
      Alert.alert(
        "Error",
        "User email not found. Please ensure you're logged in",
      );
      return;
    }

    Alert.alert(
      "Send to email",
      `Do you want to send this response to ${email}`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Send",
          onPress: async () => {
            try {
              const response = await axios.post(`${API_URL}/api/send-email`, {
                email,
                subject: `Travel Assistant Response for ${location}`,
                message,
              });
              Alert.alert("Success", response.data.message);
            } catch (error: any) {
              console.error("Error sending email:", error);
              Alert.alert(
                "Error",
                error.response?.data?.error || "Failed to send email",
              );
            }
          },
        },
      ],
    );
  };

  const askAI = async (query: string) => {
    if (!query.trim() || loading) return;

    if (!GEMINI_API_KEY || GEMINI_API_KEY.startsWith("PASTE_")) {
      setMessages((prev) => [
        ...prev,
        {
          from: "ai",
          text: "Missing API key. Paste your Gemini key into GEMINI_API_KEY at the top of this files.",
        },
      ]);
      return;
    }

    const history = [...messages, { from: "user", text: query } as Message];

    setMessages(history);
    setInput("");
    setLoading(true);

    const body = {
      system_instruction: {
        parts: [
          {
            text: `You are a helpful travel assistant for ${location}. Keep answers clear and practical.`,
          },
        ],
      },
      // Send the whole conversation so Gemini remembers earlier messages
      contents: history.map((m) => ({
        role: m.from === "user" ? "user" : "model",
        parts: [{ text: m.text }],
      })),
    };

    const headers = {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY,
    };

    let reply = "";

    // For each model: try up to 3 times, waiting longer after each 503/429.
    // If every try fails, move on to the next model.
    outer: for (const model of GEMINI_MODELS) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await axios.post(geminiUrl(model), body, { headers });

          reply =
            res.data?.candidates?.[0]?.content?.parts
              ?.map((p: any) => p.text)
              .join("") || "Sorry, I couldn't generate a response.";
          break outer;
        } catch (error: any) {
          const status = error?.response?.status;
          console.log(
            `Gemini error (${model}, try ${attempt + 1})`,
            error?.response?.data || error,
          );

          // Only retry when the server is busy or rate limiting
          if (status === 503 || status === 429) {
            await sleep(1000 * 2 ** attempt); // 1s, 2s, 4s
            continue;
          }
          // Any other error (bad key, 404 model, bad request): try the next model
          break;
        }
      }
    }

    setMessages((prev) => [
      ...prev,
      {
        from: "ai",
        text:
          reply ||
          "The AI service is busy right now. Please try again in a minute.",
      },
    ]);
    setLoading(false);
  };

  return (
    <View className="flex-1 bg-white pt-14 px-4">
      <View className="flex-row items-center mb-4">
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" color={"#000"} size={24} />
        </TouchableOpacity>
        <Text className="text-lg font-semibold">AI Assistant</Text>
      </View>
      <View className="bg-orange-100 p-3 rounded-md mb-2">
        <Text className="text-sm text-orange-600 font-medium">
          4 messages left <Text className="underline">Get More</Text>
        </Text>
      </View>

      <View className="bg-blue-50 p-3 rounded-md mb-4 mt-4">
        <Text className="text-sm text-orange-600 font-medium">
          The AI Assistant is purely informational. it does not have edit access
          to your trip plan
        </Text>
        <Text className="text-sm text-blue-600 mt-1">
          Information generated by AI Assistant may not be fully accurate
        </Text>
      </View>
      <View className="mb-4">
        <Text className="font-semibold">
          Don't know what to ask? Try these examples
        </Text>
        <View className="flex-row flex-wrap gap-2">
          {suggestions?.map((q) => (
            <TouchableOpacity
              key={q}
              className="bg-gray-100 px-4 py-2 rounded-full mb-2 mt-1"
              onPress={() => askAI(`${q} ${location}`)}
            >
              <Text className="text-sm text-gray-800">
                {q} {location}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <ScrollView>
        {messages?.map((msg, index) => (
          <View key={index} className="mb-3">
            <View
              className={`p-3 rounded-lg ${msg.from === "user" ? "bg-gray-100 self-end" : "bg-orange-50 self-start"}`}
            >
              <Text>{msg.text}</Text>
            </View>
            {msg.from == "ai" && (
              <TouchableOpacity
                onPress={() => sendEmail(msg.text)}
                className="self-start mt-1"
              >
                <Ionicons name="mail" size={20} color={"#007AFF"} />
              </TouchableOpacity>
            )}
          </View>
        ))}
        {loading && (
          <View className="bg-orange-50 self-start p-3 rounded-lg mb-3 mt-1">
            <ActivityIndicator size={"small"} color="orange" />
          </View>
        )}
      </ScrollView>

      <KeyboardAvoidingView
        behavior={Platform.OS == "ios" ? "padding" : undefined}
        keyboardVerticalOffset={80}
      >
        <View className="flex-row items-center border border-gray-300 rounded-full px-4 py-2 mb-4 bg-gray-50">
          <TextInput
            placeholder="Ask any travel related questions"
            className="flex-1 text-sm"
            value={input}
            onChangeText={setInput}
            onSubmitEditing={() => askAI(input)}
            returnKeyType="send"
          />
          <TouchableOpacity
            disabled={!input.trim() || loading}
            onPress={() => askAI(input)}
          >
            <Ionicons
              name="arrow-forward"
              size={24}
              color={input.trim() && !loading ? "black" : "#9CA3AF"}
            />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
};

export default AiChatScreen;

const styles = StyleSheet.create({});
