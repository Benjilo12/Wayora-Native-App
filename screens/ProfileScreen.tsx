import { useClerk, useUser } from "@clerk/expo";
import { Entypo, Ionicons } from "@expo/vector-icons";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import type { NavigatorScreenParams } from "@react-navigation/native";
import axios from "axios";
import dayjs from "dayjs";
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { API_URL } from "../config/api";
import type { HomeStackParamList } from "../navigation/HomeStack";

type ProfileTabParamList = {
  Home: NavigatorScreenParams<HomeStackParamList>;
  Guide: undefined;
  Profile: undefined;
};

type ProfileScreenProps = BottomTabScreenProps<ProfileTabParamList, "Profile">;

const ProfileScreen = ({ navigation }: ProfileScreenProps) => {
  const { signOut } = useClerk();
  const [trips, setTrips] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [rawTrips, setRawTrips] = useState<any[]>([]);
  const { user } = useUser();
  const handleSignout = async () => {
    try {
      await signOut();
    } catch (error) {
      console.log("Error", error);
    }
  };

  const fetchTrips = useCallback(async () => {
    try {
      const clerkUserId = user?.id;
      if (!clerkUserId) {
        setError("User not authenticated");
        return;
      }

      const response = await axios.get(`${API_URL}/api/trips`, {
        params: { clerkUserId },
      });

      const formattedTrips = response.data.trips.map((trip: any) => ({
        id: trip._id,
        name: trip.tripName,
        date: `${dayjs(trip.startDate).format("D MMM")} - ${dayjs(trip.endDate).format("D MMM, YYYY")}`,
        image: trip.background || "https://via.placeholder.com/150",
        places: trip.placesToVisit?.length || 0,
        daysLeft: dayjs(trip.startDate).isAfter(dayjs())
          ? dayjs(trip.startDate).diff(dayjs(), "days")
          : null,
      }));
      setTrips(formattedTrips);
      setRawTrips(response.data.trips);
      setError(null);
    } catch (error: any) {
      console.log("Error", error);
      setError(error?.response?.data?.error || "Failed to fetch trip");
    }
  }, [user]);

  useEffect(() => {
    const unsubscribe = navigation.addListener("focus", fetchTrips);
    if (navigation.isFocused()) {
      fetchTrips();
    }
    return unsubscribe;
  }, [fetchTrips, navigation]);

  // Deletes the trip from the database, then removes it from the lists on screen
  const deleteTrip = async (tripId: string) => {
    try {
      const clerkUserId = user?.id;
      if (!clerkUserId) {
        Alert.alert("Error", "User not authenticated");
        return;
      }

      await axios.delete(`${API_URL}/api/trips/${tripId}`, {
        params: { clerkUserId },
      });

      setTrips((prev) => prev.filter((trip) => trip.id !== tripId));
      setRawTrips((prev) => prev.filter((trip) => trip._id !== tripId));
    } catch (error: any) {
      console.log("Error deleting trip", error);
      Alert.alert(
        "Could not delete trip",
        error?.response?.data?.error ||
          `Could not reach the server at ${API_URL}.`,
      );
    }
  };

  const confirmDeleteTrip = (tripId: string, tripName: string) => {
    Alert.alert(
      "Delete trip",
      `Do you want to delete "${tripName}"? It will be removed from the app and the database, and this can't be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deleteTrip(tripId),
        },
      ],
    );
  };

  const profileImage =
    user?.imageUrl &&
    user.externalAccounts.some((acc) => acc.provider == "oauth_google")
      ? user?.imageUrl
      : "https://cdn-icons-png.flaticon.com/128/3177/3177440.png";

  const email = user?.primaryEmailAddress?.emailAddress || "No email address";
  const name = user?.fullName || "User";
  const handle = `@${user?.username || user?.id.slice(0, 8)}`;
  return (
    <SafeAreaView className="bg-white flex-1">
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        <View className="bg-pink-100 items-center pb-6 rounded-b-3xl relative">
          <View className="absolute top-4 left-4 bg-yellow-400 px-3 py-1 rounded-full">
            <Text className="text-xs text-white font-semibold">PRO</Text>
          </View>
          <View>
            <Image
              source={{ uri: profileImage }}
              className="w-24 h-24 rounded-full"
            />
          </View>
          <Text className="mt-3 text-lg font-semibold">{name}</Text>
          <Text className="text-gray-500">{handle}</Text>
          <Text className="text-gray-500 text-sm mt-1">{email}</Text>

          <View className="flex-row justify-center mt-4 space-x-12">
            <View className="items-center">
              <Text className="font-bold text-base">0</Text>
              <Text className="text-xs text-gray-500 tracking-wide mr-6">
                FOLLOWERS
              </Text>
            </View>
            <View className="items-center">
              <Text className="font-bold text-base">0</Text>
              <Text className="text-xs text-gray-500 tracking-wide">
                FOLLOWING
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={handleSignout}
            className="bg-orange-500 px-6 py-3 rounded-lg mt-4"
          >
            <Text className="text-white text-base">SignOut</Text>
          </TouchableOpacity>
        </View>

        <View className="flex-row items-center px-4 py-3 border-b border-gray-200">
          <Text className="text-sm text-orange-500 font-semibold mr-6">
            Trips
          </Text>
          <Text className="text-sm text-gray-400 mr-auto">Guides</Text>
          <TouchableOpacity className="flex-row items-center space-x-1">
            <Ionicons name="swap-vertical-outline" size={16} color="#666" />
            <Text className="text-sm text-gray-500">Sort</Text>
          </TouchableOpacity>
        </View>
        {trips.length == 0 && !error && (
          <View className="px-4 mt-4">
            <Text className="text-gray-500 text-sm">
              No trips found. Create a new trip!
            </Text>
          </View>
        )}

        {trips?.map((trip, index) => (
          <Pressable
            key={trip.id ?? rawTrips[index]?._id ?? index}
            onPress={() =>
              navigation.navigate("Home", {
                screen: "PlanTrip",
                params: {
                  trip: rawTrips[index],
                },
              })
            }
            className="flex-row items-start bg-white rounded-xl shadow-sm mx-4 mt-4 p-3"
          >
            <Image
              className="w-16 h-16 rounded-lg mr-3"
              source={{ uri: trip.image }}
            />
            <View className="flex-1">
              {/* A ternary, not &&: daysLeft can be 0, and a bare 0 crashes React Native
                  with "Text strings must be rendered within a <Text> component" */}
              {trip.daysLeft ? (
                <View className="items-start mb-1">
                  <Text className="text-xs text-orange-600 bg-orange-100 px-2 py-0.5 rounded-full overflow-hidden">
                    In {trip.daysLeft} days
                  </Text>
                </View>
              ) : null}
              <Text className="text-sm font-semibold text-gray-900 mb-1">
                {trip?.name}
              </Text>
              <View className="flex-row items-center">
                <Image
                  className="w-4 h-4 rounded-full mr-2"
                  source={{ uri: profileImage }}
                />
                <Text className="text-sm text-gray-500 flex-shrink">
                  {trip.date} · {trip.places}{" "}
                  {trip.places === 1 ? "place" : "places"}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() => confirmDeleteTrip(trip.id, trip.name)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              className="pl-2 pr-1 pt-1 self-start"
            >
              <Entypo name="dots-three-vertical" size={14} color="#9CA3AF" />
            </TouchableOpacity>
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};

export default ProfileScreen;
