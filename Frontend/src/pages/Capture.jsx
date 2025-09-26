import { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { io } from "socket.io-client";
import axios from "axios";

function Capture() {
    const [count, setCount] = useState(() => Number(sessionStorage.getItem("count")) || 0);
    const [finalc, setFinalc] = useState(() => Number(sessionStorage.getItem("finalc")) || 0);
    const [isTracking, setIsTracking] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [statusMessage, setStatusMessage] = useState("Get ready to start your workout!");
    const [currentAngle, setCurrentAngle] = useState(null);
    const [connectionStatus, setConnectionStatus] = useState("disconnected");
    const socketRef = useRef(null);
    const videoRef = useRef(null);
    const navigate = useNavigate();
    const location = useLocation();

    const exerciseId = location.state?.exerciseId;
    const reps = location.state?.reps;
    const exerciseName = location.state?.exerciseName;

    console.log("Exercise:", exerciseName);

    // Helper function to get status message color
    const getStatusColor = (message) => {
        if (message.includes("Excellent") || message.includes("Perfect")) {
            return "text-green-400";
        } else if (message.includes("Good") || message.includes("completed")) {
            return "text-blue-400";
        } else if (message.includes("can't see") || message.includes("Move closer")) {
            return "text-orange-400";
        } else if (message.includes("Get into") || message.includes("Position")) {
            return "text-yellow-400";
        } else {
            return "text-white";
        }
    };

    // Helper function to get motivational messages based on progress
    const getMotivationalMessage = (currentCount, targetReps) => {
        const progress = (currentCount / targetReps) * 100;

        if (progress === 0) {
            return "Let's get started! You've got this! 💪";
        } else if (progress < 25) {
            return "Great start! Keep going strong! 🔥";
        } else if (progress < 50) {
            return "You're doing amazing! Halfway there! 🚀";
        } else if (progress < 75) {
            return "Fantastic work! Almost there! ⚡";
        } else if (progress < 100) {
            return "So close! Push through to the finish! 🏆";
        } else {
            return "Incredible! You've completed your goal! 🎉";
        }
    };

    useEffect(() => {
        const countEvent = exerciseName === "Push Ups" ? "pushup_count" : "squat_count";
        const statusEvent = exerciseName === "Push Ups" ? "pushup_status" : "squat_status";

        socketRef.current = io("http://localhost:3001", {
            transports: ["websocket"],
            reconnection: true,
            reconnectionAttempts: 5,
            reconnectionDelay: 1000,
        });

        socketRef.current.on("connect", () => {
            console.log("Socket connected");
            setConnectionStatus("connected");
        });

        socketRef.current.on(countEvent, (data) => {
            setCount(data.count);
            sessionStorage.setItem("count", data.count);
        });

        socketRef.current.on(statusEvent, (data) => {
            // Use the user-friendly message if available, otherwise fall back to technical status
            const displayMessage = data.message || data.status || "Processing...";
            setStatusMessage(displayMessage);

            // Set angle if available
            if (data.angle) {
                setCurrentAngle(data.angle);
            }
        });

        socketRef.current.on("disconnect", (reason) => {
            console.log("Socket disconnected:", reason);
            setConnectionStatus("disconnected");
            if (reason === "io server disconnect") {
                socketRef.current.connect();
            }
        });

        socketRef.current.on("connect_error", (err) => {
            console.log("Connection error:", err.message);
            setConnectionStatus("error");
        });

        return () => {
            if (socketRef.current) {
                socketRef.current.off(countEvent);
                socketRef.current.off(statusEvent);
                socketRef.current.off("connect");
                socketRef.current.off("disconnect");
                socketRef.current.off("connect_error");
                socketRef.current.disconnect();
            }
            stopVideoStream();
        };
    }, [exerciseName]);

    const startVideoStream = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: 1280 },
                    height: { ideal: 720 },
                    facingMode: "user"
                }
            });
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
            }
        } catch (err) {
            console.error("Error accessing camera:", err);
            alert("Could not access camera. Please check permissions.");
        }
    };

    const stopVideoStream = () => {
        if (videoRef.current?.srcObject) {
            const stream = videoRef.current.srcObject;
            const tracks = stream.getTracks();

            tracks.forEach(track => {
                track.stop();
                stream.removeTrack(track);
            });

            videoRef.current.srcObject = null;
        }
    };

    const startTracking = async () => {
        try {
            setIsLoading(true);
            await startVideoStream();

            const apiEndpoint = exerciseName === "Push Ups" ? "start_pushup" : "start_squat";
            await fetch(`http://localhost:3000/flask/${apiEndpoint}`);

            setIsTracking(true);
            setStatusMessage("Starting exercise tracking...");
        } catch (err) {
            console.error("Error starting tracking:", err);
            setStatusMessage("Error starting tracking. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    const stopTracking = async () => {
        try {
            const apiEndpoint = exerciseName === "Push Ups" ? "stop_pushup" : "stop_squat";
            await fetch(`http://localhost:3000/flask/${apiEndpoint}`);

            stopVideoStream();
            setIsTracking(false);
            setFinalc(count);
            sessionStorage.setItem("finalc", count);
            setCount(0);
            sessionStorage.setItem("count", 0);
            setStatusMessage("Exercise tracking stopped. Great work!");
        } catch (err) {
            console.error("Error stopping tracking:", err);
            setStatusMessage("Error stopping tracking.");
        }
    };

    const handleCompleteExercise = async (exerciseId) => {
        try {
            const token = localStorage.getItem("JwtToken");
            if (!token) {
                console.error("No JWT token found in localStorage");
                return;
            }

            const response = await axios.put(
                `http://localhost:3000/ActiveChallenge/update/${token}`,
                { exerciseId },
                {
                    headers: {
                        Authorization: `Bearer ${token}`,
                        "Content-Type": "application/json",
                    },
                }
            );

            console.log("Exercise marked as completed:", response.data);
            return true;
        } catch (error) {
            console.error("Error completing exercise:", error);
            return false;
        }
    };

    useEffect(() => {
        if (count === reps && reps > 0) {
            const completeExercise = async () => {
                stopVideoStream();
                const success = await handleCompleteExercise(exerciseId);
                if (success) {
                    setStatusMessage("🎉 Congratulations! Exercise completed successfully!");
                } else {
                    setStatusMessage("Exercise completed! (Failed to update server)");
                }
            };
            completeExercise();
        }
    }, [count, reps, exerciseId]);

    const handleNavigate = () => {
        stopVideoStream();
        navigate("/", { state: { finalc } });
        sessionStorage.setItem('finalc', 0);
    };

    return (
        <div className="flex flex-col items-center justify-center min-h-screen p-4 bg-[#0a192f] relative overflow-hidden">
            <div className="absolute top-0 left-0 w-32 h-32 bg-purple-500 opacity-50 blur-2xl rounded-full"></div>
            <div className="absolute bottom-0 right-0 w-32 h-32 bg-teal-400 opacity-50 blur-2xl rounded-full"></div>

            <h1 className="text-3xl font-bold mb-6 text-white">{exerciseName} Counter</h1>

            {/* Connection Status Indicator */}
            <div className="mb-4 flex items-center space-x-2">
                <div className={`w-3 h-3 rounded-full ${connectionStatus === "connected" ? "bg-green-400" :
                        connectionStatus === "error" ? "bg-red-400" : "bg-yellow-400"
                    }`}></div>
                <span className="text-sm text-gray-300">
                    {connectionStatus === "connected" ? "Connected" :
                        connectionStatus === "error" ? "Connection Error" : "Connecting..."}
                </span>
            </div>

            <div className="mb-6 bg-black p-4 rounded-lg shadow-lg border border-gray-700">
                {!isTracking ? (
                    <button
                        onClick={startTracking}
                        disabled={isLoading}
                        className={`px-6 py-2 rounded-md font-medium ${isLoading
                            ? 'bg-gray-400 cursor-not-allowed'
                            : 'bg-green-500 hover:bg-green-600 text-white'
                            } transition-colors`}
                    >
                        {isLoading ? "Starting..." : "Start Tracking"}
                    </button>
                ) : (
                    <button
                        onClick={stopTracking}
                        className="px-6 py-2 rounded-md font-medium bg-red-500 hover:bg-red-600 text-white transition-colors"
                    >
                        Stop Tracking
                    </button>
                )}
            </div>

            {/* Count Displays in Circles */}
            <div className="mb-6 flex space-x-6">
                <div className="text-center">
                    <div className="w-24 h-24 flex items-center justify-center rounded-full bg-gray-800 text-white text-xl font-semibold border-4 border-teal-400">
                        {reps}
                    </div>
                    <p className="text-sm text-gray-300 mt-2">Target</p>
                </div>
                <div className="text-center">
                    <div className="w-24 h-24 flex items-center justify-center rounded-full bg-gray-800 text-white text-xl font-semibold border-4 border-teal-400">
                        {count}
                    </div>
                    <p className="text-sm text-gray-300 mt-2">Current</p>
                </div>
                <div className="text-center">
                    <div className="w-24 h-24 flex items-center justify-center rounded-full bg-gray-800 text-white text-xl font-semibold border-4 border-purple-500">
                        {finalc}
                    </div>
                    <p className="text-sm text-gray-300 mt-2">Final</p>
                </div>
            </div>

            {/* Progress Bar */}
            {reps > 0 && (
                <div className="mb-4 w-full max-w-md">
                    <div className="flex justify-between text-sm text-gray-300 mb-1">
                        <span>Progress</span>
                        <span>{Math.round((count / reps) * 100)}%</span>
                    </div>
                    <div className="w-full bg-gray-700 rounded-full h-2">
                        <div
                            className="bg-gradient-to-r from-purple-500 to-teal-400 h-2 rounded-full transition-all duration-300 ease-out"
                            style={{ width: `${Math.min((count / reps) * 100, 100)}%` }}
                        ></div>
                    </div>
                </div>
            )}

            {/* Status Messages */}
            <div className="mb-4 text-center space-y-2">
                <p className={`text-lg font-medium ${getStatusColor(statusMessage)}`}>
                    {statusMessage}
                </p>
                {isTracking && (
                    <p className="text-sm text-gray-300">
                        {getMotivationalMessage(count, reps)}
                    </p>
                )}
                {currentAngle && isTracking && (
                    <p className="text-xs text-gray-400">
                        Angle: {currentAngle.toFixed(1)}°
                    </p>
                )}
            </div>

            <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-screen object-contain rounded-lg border-2 
               transition-all duration-300 border-green-400"
            />

            <button
                onClick={handleNavigate}
                className="mt-6 px-6 py-2 rounded-md font-medium bg-blue-500 hover:bg-blue-600 text-white transition-colors relative z-10"
            >
                Done
            </button>
        </div>
    );
}

export default Capture;