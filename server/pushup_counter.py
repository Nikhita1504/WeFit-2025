import cv2
import mediapipe as mp
import numpy as np
import time
import threading

mp_pose = mp.solutions.pose
mp_drawing = mp.solutions.drawing_utils

class PushupCounter:
    def __init__(self, socketio):
        self.socketio = socketio
        self.stop_event = threading.Event()
        self.counter = 0
        self.last_frame = None
        # Confidence tracking
        self.confidence_threshold = 0.65  # Minimum confidence for landmarks
        # State variables with hysteresis
        self.state = "up"
        self.last_rep_time = 0
        # Keep track of angles for smoothing
        self.angle_history = []
        self.history_size = 5  # Number of frames to keep for smoothing
        # Visibility tracking
        self.min_visibility = 0.5  # Minimum visibility score for landmarks
        # Debug counters
        self.frame_count = 0
        self.last_debug_time = time.time()
        self.consecutive_invalid = 0
        self.consecutive_no_person = 0

    def calculate_angle(self, a, b, c):
        """Calculate the angle between three points."""
        if None in (a, b, c):
            return None
            
        a, b, c = np.array(a), np.array(b), np.array(c)
        radians = np.arctan2(c[1] - b[1], c[0] - b[0]) - np.arctan2(a[1] - b[1], a[0] - b[0])
        angle = np.abs(radians * 180.0 / np.pi)
        return angle if angle <= 180 else 360 - angle

    def get_body_orientation(self, landmarks):
        """Determines whether the body is in a valid pushup position."""
        # Check if essential landmarks are visible
        key_points = [
            mp_pose.PoseLandmark.LEFT_SHOULDER,
            mp_pose.PoseLandmark.LEFT_ELBOW,
            mp_pose.PoseLandmark.LEFT_WRIST,
            mp_pose.PoseLandmark.RIGHT_SHOULDER,
            mp_pose.PoseLandmark.RIGHT_ELBOW,
            mp_pose.PoseLandmark.RIGHT_WRIST,
            mp_pose.PoseLandmark.LEFT_HIP,
            mp_pose.PoseLandmark.RIGHT_HIP
        ]
        
        # Check visibility of all key points
        missing_points = []
        for point in key_points:
            if landmarks[point.value].visibility < self.min_visibility:
                missing_points.append(point.name)
        
        if missing_points:
            return "missing_landmarks", missing_points
        
        # Calculate body alignment
        # For pushups, we want to verify the body is roughly horizontal (plank position)
        left_shoulder = landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value]
        right_shoulder = landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value]
        left_hip = landmarks[mp_pose.PoseLandmark.LEFT_HIP.value]
        right_hip = landmarks[mp_pose.PoseLandmark.RIGHT_HIP.value]
        left_ankle = landmarks[mp_pose.PoseLandmark.LEFT_ANKLE.value]
        right_ankle = landmarks[mp_pose.PoseLandmark.RIGHT_ANKLE.value]
        
        # Check if shoulders and hips are at similar heights (horizontal alignment)
        # Calculate average y positions
        shoulder_y = (left_shoulder.y + right_shoulder.y) / 2
        hip_y = (left_hip.y + right_hip.y) / 2
        ankle_y = (left_ankle.y + right_ankle.y) / 2
        
        # In a proper pushup position, shoulders and hips should be at similar heights
        # and ankles should be higher than hips (or at similar height for knees-down pushups)
        height_diff = abs(shoulder_y - hip_y)
        
        if height_diff < 0.15:  # Shoulders and hips are roughly aligned horizontally
            return "plank", None
        else:
            return "not_horizontal", height_diff

    def get_smoothed_angle(self, new_angle):
        """Apply smoothing to angle measurements to reduce noise."""
        if new_angle is None:
            return None
            
        self.angle_history.append(new_angle)
        if len(self.angle_history) > self.history_size:
            self.angle_history.pop(0)
            
        # Return median value to filter outliers
        return np.median(self.angle_history)

    def get_user_friendly_status(self, technical_status, angle=None, orientation_info=None):
        """Convert technical status to user-friendly messages."""
        if technical_status == "ready":
            return "Get ready - position yourself for push-ups!"
        
        elif technical_status == "no_person":
            self.consecutive_no_person += 1
            if self.consecutive_no_person < 30:
                return "Step into view of the camera"
            else:
                return "Make sure you're visible in the camera frame"
        
        elif technical_status == "invalid_position":
            self.consecutive_invalid += 1
            if orientation_info:
                orientation_type, details = orientation_info
                if orientation_type == "missing_landmarks":
                    return "Move closer to camera - can't see all body parts"
                elif orientation_type == "not_horizontal":
                    return "Get into plank position - keep body straight"
            
            if self.consecutive_invalid < 60:
                return "Get into push-up position (plank pose)"
            else:
                return "Position yourself horizontally - body should be straight like a plank"
        
        elif "angle:" in technical_status:
            # Reset consecutive counters when we have valid detection
            self.consecutive_invalid = 0
            self.consecutive_no_person = 0
            
            if ",up" in technical_status:
                if angle and angle > 140:
                    return "Perfect position! Ready for next push-up"
                else:
                    return "Push up completely - straighten your arms"
            
            elif ",down" in technical_status:
                return "Good! Now push back up"
            
            elif ",counted" in technical_status:
                return f"Excellent! Push-up #{self.counter} completed!"
            
            else:
                if angle:
                    if angle < 100:
                        return "Lower your chest more to complete the push-up"
                    elif angle > 140:
                        return "Perfect form! Continue the movement"
                    else:
                        return "Keep going - maintain proper form"
                return "Performing push-up..."
        
        return technical_status  # Fallback to technical status

    def process_frames(self):
        """Worker thread function to process frames."""
        print("💪 Starting pushup counter - camera capture...")
        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            print("❌ Error: Could not open video capture")
            return

        print("✅ Camera opened successfully")
        
        # Reset counter and state
        self.counter = 0
        self.state = "up"
        self.last_rep_time = 0
        self.angle_history = []
        self.frame_count = 0
        self.consecutive_invalid = 0
        self.consecutive_no_person = 0
        
        # Define pushup angle thresholds
        pushup_down_angle = 90   # Angle below which we consider a pushup "down"
        pushup_up_angle = 160    # Angle above which we consider a pushup "up"
        
        print(f"💪 Push-up thresholds: Down < {pushup_down_angle}°, Up > {pushup_up_angle}°")
        
        try:
            with mp_pose.Pose(
                min_detection_confidence=0.7,
                min_tracking_confidence=0.7
            ) as pose:
                print("🤖 MediaPipe Pose initialized for push-ups")
                
                while not self.stop_event.is_set() and cap.isOpened():
                    success, image = cap.read()
                    if not success:
                        print("❌ Error: Failed to read frame")
                        break

                    if image is None or image.size == 0:
                        continue

                    self.frame_count += 1
                    
                    # Debug output every 30 frames (roughly every second at 30fps)
                    current_time = time.time()
                    if self.frame_count % 30 == 0:
                        fps = 30 / (current_time - self.last_debug_time) if current_time - self.last_debug_time > 0 else 0
                        print(f"📊 Frame {self.frame_count}, FPS: {fps:.1f}, Count: {self.counter}, State: {self.state}")
                        self.last_debug_time = current_time

                    # Process image to detect pose
                    image.flags.writeable = False
                    image_rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
                    results = pose.process(image_rgb)
                    
                    # Status reporting
                    technical_status = "ready"
                    current_angle = None
                    orientation_info = None
                    
                    if results.pose_landmarks:
                        landmarks = results.pose_landmarks.landmark
                        
                        # Get body orientation
                        orientation_result = self.get_body_orientation(landmarks)
                        if len(orientation_result) == 2:
                            orientation, details = orientation_result
                            orientation_info = (orientation, details)
                        else:
                            orientation = orientation_result
                        
                        if orientation == "plank":
                            # Get coordinates for both arms
                            left_shoulder = [landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value].x,
                                           landmarks[mp_pose.PoseLandmark.LEFT_SHOULDER.value].y]
                            left_elbow = [landmarks[mp_pose.PoseLandmark.LEFT_ELBOW.value].x,
                                         landmarks[mp_pose.PoseLandmark.LEFT_ELBOW.value].y]
                            left_wrist = [landmarks[mp_pose.PoseLandmark.LEFT_WRIST.value].x,
                                        landmarks[mp_pose.PoseLandmark.LEFT_WRIST.value].y]
                            
                            right_shoulder = [landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].x,
                                            landmarks[mp_pose.PoseLandmark.RIGHT_SHOULDER.value].y]
                            right_elbow = [landmarks[mp_pose.PoseLandmark.RIGHT_ELBOW.value].x,
                                          landmarks[mp_pose.PoseLandmark.RIGHT_ELBOW.value].y]
                            right_wrist = [landmarks[mp_pose.PoseLandmark.RIGHT_WRIST.value].x,
                                         landmarks[mp_pose.PoseLandmark.RIGHT_WRIST.value].y]
                            
                            # Calculate angles for both arms
                            left_angle = self.calculate_angle(left_shoulder, left_elbow, left_wrist)
                            right_angle = self.calculate_angle(right_shoulder, right_elbow, right_wrist)
                            
                            # Use average of both arms if both are visible
                            if left_angle is not None and right_angle is not None:
                                angle = (left_angle + right_angle) / 2
                            elif left_angle is not None:
                                angle = left_angle
                            elif right_angle is not None:
                                angle = right_angle
                            else:
                                angle = None
                            
                            # Apply smoothing
                            smoothed_angle = self.get_smoothed_angle(angle)
                            current_angle = smoothed_angle
                            
                            if smoothed_angle is not None:
                                technical_status = f"angle:{smoothed_angle:.1f},{self.state}"
                                
                                current_time = time.time()
                                time_since_last_rep = current_time - self.last_rep_time
                                
                                # State machine logic with hysteresis
                                if self.state == "up" and smoothed_angle < pushup_down_angle:
                                    self.state = "down"
                                    technical_status = f"angle:{smoothed_angle:.1f},down"
                                    print(f"⬇️ Push-up DOWN detected! Angle: {smoothed_angle:.1f}°")
                                    
                                elif self.state == "down" and smoothed_angle > pushup_up_angle:
                                    # Ensure minimum time between reps (1 second)
                                    if time_since_last_rep > 1:
                                        self.counter += 1
                                        self.last_rep_time = current_time
                                        technical_status = f"angle:{smoothed_angle:.1f},counted"
                                        print(f"🏆 PUSH-UP COMPLETED! Count: {self.counter}, Angle: {smoothed_angle:.1f}°")
                                        
                                        # Emit count via socketio if available
                                        if self.socketio:
                                            try:
                                                self.socketio.emit("pushup_count", {"count": self.counter})
                                                print(f"📤 Emitted count to frontend: {self.counter}")
                                            except Exception as e:
                                                print(f"❌ Error emitting count: {e}")
                                    else:
                                        print(f"⏱️ Too soon for next rep (waited {time_since_last_rep:.1f}s)")
                                    self.state = "up"
                        else:
                            technical_status = "invalid_position"
                            if self.frame_count % 60 == 0:  # Print less frequently for invalid position
                                print(f"⚠️ Invalid push-up position detected: {orientation}")
                    else:
                        technical_status = "no_person"
                        if self.frame_count % 60 == 0:  # Print less frequently when no person
                            print(f"👤 No person detected in frame")
                    
                    # Convert technical status to user-friendly message
                    user_friendly_status = self.get_user_friendly_status(
                        technical_status, 
                        current_angle, 
                        orientation_info
                    )
                    
                    # Emit both technical and user-friendly status to frontend
                    if self.socketio:
                        try:
                            self.socketio.emit("pushup_status", {
                                "status": technical_status,
                                "message": user_friendly_status,
                                "angle": current_angle,
                                "count": self.counter
                            })
                        except Exception as e:
                            if self.frame_count % 60 == 0:  # Don't spam error messages
                                print(f"❌ Error emitting status: {e}")
                    
            print("🛑 Pose processing stopped")
        except Exception as e:
            print(f"💥 Error in processing thread: {e}")
            import traceback
            traceback.print_exc()
        finally:
            cap.release()
            print("📷 Camera released")

    def main(self):
        """Main entry point when run directly"""
        try:
            print("🚀 Starting pushup counter...")
            processing_thread = self.start()
            
            # Keep the main thread alive
            while not self.stop_event.is_set():
                time.sleep(1)
                print(f"💪 Current count: {self.counter}")
                
        except KeyboardInterrupt:
            print("\n🛑 Stopping pushup counter...")
        finally:
            self.stop()
            if processing_thread.is_alive():
                processing_thread.join()

    def start(self):
        """Start pushup counter with processing thread."""
        print("🔄 Clearing stop event and starting processing thread...")
        self.stop_event.clear()  # Make sure the event is cleared
        processing_thread = threading.Thread(target=self.process_frames)
        processing_thread.daemon = True  # Make thread exit when main program exits
        processing_thread.start()
        print(f"✅ Processing thread started: {processing_thread.is_alive()}")
        
        return processing_thread

    def stop(self):
        """Stop all threads."""
        print("🛑 Stopping pushup counter...")
        self.stop_event.set()

if __name__ == "__main__":
    counter = PushupCounter(None)
    counter.main()