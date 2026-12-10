import { Text, View, StyleSheet } from "react-native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import HomeScreen from "../screens/HomeScreen";
import NewTripScreeen from "../screens/NewTripScreeen";
import PlanTripScreen from "../screens/PlanTripScreen";
import AiChatScreen from "../screens/AiChatScreen";
import MapScreen from "../screens/MapScreen";

export type HomeStackParamList = {
  HomeMain: undefined;
  NewTrip: undefined;
  PlanTrip: { trip: any };
  AIChat: { location?: string };
  Map: {
    places: any[];
    destinationCoordinates?: { lat: number; lng: number };
    destinationName?: string;
  };
};

//? Define the HomeStack component
const HomeStack = () => {
  const Stack = createNativeStackNavigator<HomeStackParamList>();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="HomeMain" component={HomeScreen} />
      <Stack.Screen name="NewTrip" component={NewTripScreeen} />
      <Stack.Screen name="PlanTrip" component={PlanTripScreen} />
      <Stack.Screen name="AIChat" component={AiChatScreen} />
      <Stack.Screen name="Map" component={MapScreen} />
    </Stack.Navigator>
  );
};

export default HomeStack;

const styles = StyleSheet.create({});
