import RoomChat from "../components/RoomChat";

// Route lama /room tetap bekerja dan memakai komponen yang sama
// dengan halaman utama, agar link room yang sudah dibagikan tidak rusak.
export default function RoomPage() {
  return <RoomChat />;
}
