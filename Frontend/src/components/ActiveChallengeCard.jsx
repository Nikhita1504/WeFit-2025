import React, { useState, useEffect, useContext, useCallback } from "react";
import { IoCheckmarkCircle } from "react-icons/io5";
import axios from "axios";
import { ToastContainer, toast } from 'react-toastify';
import ProgressCircle from "./ui/ProgressCircle";
import TimerActiveChallenge from "./ui/TimerActiveChallenge";
import useFitnessData from "../Utils/useStepCount";
import getBalance from "../Utils/getbalance";
import Contractcontext from "../context/contractcontext";
import walletcontext from "../context/walletcontext";
import { ethers } from "ethers";
import { useNavigate } from "react-router-dom";
import { FiCamera, FiDollarSign, FiGift, FiLoader } from 'react-icons/fi';
import Confetti from 'react-confetti';
import 'react-toastify/dist/ReactToastify.css';


const API_BASE_URL = "http://localhost:3000";
const JWT_TOKEN_KEY = "JwtToken";
const CHALLENGE_STEPS_KEY = "challengeInitialSteps";

const ActiveChallengeCard = () => {

  const [challengeData, setChallengeData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isClaiming, setIsClaiming] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const [windowWidth, setWindowWidth] = useState(0);
  const [windowHeight, setWindowHeight] = useState(0);


  const { contract } = useContext(Contractcontext);
  const { Setbalance, account } = useContext(walletcontext);
  const navigate = useNavigate();


  const getJwtToken = () => {
    const token = localStorage.getItem(JWT_TOKEN_KEY);
    if (!token) {
      throw new Error("User not authenticated");
    }
    return token;
  };


  const createAuthConfig = () => {
    const token = getJwtToken();
    return {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    };
  };

  
  const fetchActiveChallenge = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      
      const token = getJwtToken();
      const response = await axios.get(
        `${API_BASE_URL}/ActiveChallenge/get/${token}`
      );

      if (response.data) {
        setChallengeData(response.data);
      } else {
        throw new Error("No active challenge found");
      }
    } catch (err) {
      if (err.response?.status === 404) {
        setChallengeData(null);
        setError(null);
      } else {
        setError(err.message);
        console.error("Error fetching active challenge:", err);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // API call functions
  const completeChallenge = async () => {
    try {
      const token = getJwtToken();
      const response = await axios.put(
        `${API_BASE_URL}/ActiveChallenge/update/challenge/${token}`,
        {},
        createAuthConfig()
      );

      console.log("Challenge completed successfully:", response.data);
      toast.success("Active challenge completed successfully!");
    } catch (error) {
      console.error("Error completing challenge:", error);
      throw new Error("Failed to complete challenge");
    }
  };

  const addToHistory = async () => {
    try {
      const token = getJwtToken();
      const response = await axios.post(
        `${API_BASE_URL}/history/create/${token}`,
        {},
        createAuthConfig()
      );

      console.log("History created successfully:", response.data);
      toast.success("History created successfully!");
    } catch (error) {
      console.error("Error creating history:", error);
      throw new Error("Failed to create history");
    }
  };

  const increaseChallengeWon = async () => {
    try {
      const token = getJwtToken();
      await axios.put(
        `${API_BASE_URL}/api/users/updateChallengeWon/${token}`,
        {},
        createAuthConfig()
      );
    } catch (error) {
      console.error("Error updating challenge won:", error);
      throw new Error("Failed to update challenge won count");
    }
  };

  const addRewardsEarned = async () => {
    try {
      const token = getJwtToken();
      await axios.put(
        `${API_BASE_URL}/api/users/updateRewardsEarned/${token}`,
        { rewardAmount: challengeData.rewardsEarned },
        createAuthConfig()
      );
    } catch (error) {
      console.error("Error updating rewards earned:", error);
      throw new Error("Failed to update rewards earned");
    }
  };

  const deleteChallenge = async () => {
    try {
      const token = getJwtToken();
      const response = await axios.delete(
        `${API_BASE_URL}/ActiveChallenge/delete/${token}`,
        createAuthConfig()
      );

      console.log("Challenge deleted successfully:", response.data);
      localStorage.removeItem(CHALLENGE_STEPS_KEY);
      toast.success("Active challenge deleted successfully!");
      
      // Refresh challenge data
      await fetchActiveChallenge();
    } catch (error) {
      console.error("Error deleting challenge:", error);
      throw new Error("Failed to delete challenge");
    }
  };

  // Main claim reward function
  const handleClaimReward = async () => {
    if (!contract) {
      toast.error("Contract not connected.");
      return;
    }
  
    if (!account) {
      toast.error("Wallet not connected.");
      return;
    }
  
    try {
      setIsClaiming(true);
  
      // Get contract balance and user goal
      const [contractBalance, userGoal] = await Promise.all([
        contract.getContractBalance(),
        contract.getUserGoal(account)
      ]);
  
      if (!userGoal || userGoal.length < 2) {
        throw new Error("Failed to fetch user goal");
      }
  
      const [stake, reward] = userGoal;
      const formattedContractBalance = ethers.formatEther(contractBalance);
      const formattedReward = ethers.formatEther(reward);
  
      // Check if contract has enough balance
      if (parseFloat(formattedContractBalance) < parseFloat(formattedReward)) {
        throw new Error("Insufficient contract balance to claim rewards");
      }
  
      // Claim reward from contract
      const tx = await contract.claimReward();
      await tx.wait();
  
      // Update balance
      const balance = await getBalance(account);
      console.log("New balance:", balance * 156697);
      Setbalance(balance);
  
      toast.success("Rewards claimed successfully!");
  
      // Execute post-claim actions
      await Promise.all([
        completeChallenge(),
        increaseChallengeWon(),
        addRewardsEarned(),
        addToHistory()
      ]);
  
      // Finally delete the challenge
      await deleteChallenge();
  
      toast.success(`Congratulations! You have earned ${challengeData.rewardsEarned} ETH for completing the challenge!`, {
        autoClose: 7000
      });
  
    } catch (error) {
      console.error("Error claiming reward:", error);
      toast.error(error.message || "Failed to claim rewards");
    } finally {
      setIsClaiming(false);
    }
  };

  const handleCompleteExercise = async (exerciseId) => {
    try {
      const token = getJwtToken();
      const requestBody = { exerciseId };

      const response = await axios.put(
        `${API_BASE_URL}/ActiveChallenge/update/${token}`,
        requestBody,
        createAuthConfig()
      );

      console.log("Exercise marked as completed:", response.data);
      
      // Find the completed exercise name for the message
      const completedExercise = challengeData?.exercises?.find(ex => ex._id === exerciseId);
      const exerciseName = completedExercise ? completedExercise.name : "Exercise";
      
      toast.success(`Great job! ${exerciseName} completed successfully! Keep going!`, {
        autoClose: 5000
      });
      
      // Refresh challenge data
      await fetchActiveChallenge();
    } catch (error) {
      console.error("Error completing exercise:", error);
      toast.error("Failed to complete exercise");
    }
  };

  const handleCaptureClick = (exerciseId, reps, exerciseName) => {
    navigate("/capture", { state: { exerciseId, reps, exerciseName } });
  };

  const handleDeleteChallenge = async () => {
    try {
      await deleteChallenge();
    } catch (error) {
      toast.error(error.message || "Failed to delete challenge");
    }
  };

  // Initialize component
  useEffect(() => {
    fetchActiveChallenge();
    
    // Set window dimensions for confetti
    const updateWindowDimensions = () => {
      setWindowWidth(window.innerWidth);
      setWindowHeight(window.innerHeight);
    };
    
    updateWindowDimensions();
    window.addEventListener('resize', updateWindowDimensions);
    
    return () => window.removeEventListener('resize', updateWindowDimensions);
  }, [fetchActiveChallenge]);

  // Compute derived values
  const filteredExercises = challengeData?.exercises?.filter(
    (exercise) => exercise.name !== "s"
  ) || [];
  
  const totalExercises = filteredExercises.length;
  const completedExercises = filteredExercises.filter(
    (ex) => ex.isCompleted
  ).length;
  
  const completionPercentage = totalExercises > 0 
    ? (completedExercises / totalExercises) * 100 
    : 0;
    
  const allExercisesCompleted = completedExercises === totalExercises;
  const stepsExercise = challengeData?.exercises?.find((ex) => ex.name === "steps");

  // Loading state
  // if (loading) {
  //   return (
  //     <div className="flex items-center justify-center h-[700px] bg-[#1A0F2B] border-4 border-solid border-[#301F4C] rounded-[23px]">
  //       <div className="flex items-center gap-2 text-white">
  //         <FiLoader className="animate-spin w-5 h-5" />
  //         Loading...
  //       </div>
  //     </div>
  //   );
  // }

  // Error state
  if (error) {
    return (
      <div className="flex items-center justify-center h-[700px] bg-[#1A0F2B] border-4 border-solid border-[#301F4C] rounded-[23px]">
        <div className="text-red-400 text-center p-8">
          <div className="text-xl mb-2">Error</div>
          <div>{error}</div>
        </div>
      </div>
    );
  }

  // No challenge state
  if (!challengeData) {
    return (
      <div className="flex flex-col grow shrink self-stretch bg-[#1A0F2B] border-4 border-solid border-[#301F4C] rounded-[23px] h-[700px] min-w-[534px] max-md:max-w-full items-center justify-center">
        <div className="text-white text-xl p-8 text-center">
          No active challenge added currently
        </div>
      </div>
    );
  }

  return (
    <>
      {showCelebration && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <Confetti
            width={windowWidth}
            height={windowHeight}
            recycle={false}
            numberOfPieces={300}
            gravity={0.15}
          />
          {allExercisesCompleted && (
            <div className="bg-purple-900/90 p-4 rounded-lg max-w-xs text-center animate-bounce">
              <h3 className="text-xl font-bold text-white mb-1">🎉 Congrats!</h3>
              <p className="text-white text-sm mb-1">Challenge Completed!</p>
              <p className="text-yellow-300 text-xs font-medium">
                You earned {challengeData.rewardsEarned} ETH
              </p>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col grow shrink self-stretch bg-[#1A0F2B] border-4 border-solid border-[#301F4C] rounded-[23px] h-[700px] min-w-[400px] max-md:max-w-full">
        {/* Header section */}
        <div className="flex flex-col justify-center py-4 pr-10 pl-9 w-full bg-gradient-to-r from-[#2B1748] to-[#3A225D] min-h-[55px] rounded-[22px_22px_0px_0px] border-b border-[#4A2D7A] max-md:px-5 max-md:max-w-full">
          <div className="flex justify-between items-center max-md:max-w-full">
            <div className="self-stretch my-auto text-xl font-medium leading-none bg-clip-text text-transparent bg-gradient-to-r from-green-400 to-emerald-300">
              Active Challenge
            </div>
            <div className="flex gap-2 items-center self-stretch my-auto text-xs leading-6 text-center text-white whitespace-nowrap">
              <div className="flex gap-1.5 items-center self-stretch px-2 py-1 my-auto bg-yellow-800/80 border border-orange-500 border-solid rounded-[37px]">
                <div className="self-stretch my-auto font-medium">
                  {challengeData.exercises[0]?.completedReps || 0}
                </div>
              </div>
              <div className="gap-1.5 self-stretch px-3 py-1 my-auto bg-blue-900/80 border border-violet-700 border-solid rounded-[37px] font-medium">
                Today
              </div>
            </div>
          </div>
        </div>

        {/* Main content */}
        <div className="self-center flex flex-col flex-1 mt-7 w-full px-6 max-w-full overflow-y-auto">
          {/* Exercises list */}
          <div className="text-lg leading-none text-white max-md:max-w-full mb-6">
            {filteredExercises.map((exercise) => (
              <div 
                key={exercise._id} 
                className="mb-3 p-3 bg-[#2B1748]/50 rounded-lg border border-[#3A225D] hover:bg-[#3A225D]/30 transition-colors"
              >
                <div className="flex gap-2 items-center">
                  {exercise.reps === exercise.completedReps ? (
                    <IoCheckmarkCircle className="text-green-400 w-5 h-5" />
                  ) : (
                    <div className="w-5 h-5 rounded-full border-2 border-purple-400"></div>
                  )}
                  <span className="font-medium">
                    {exercise.name} <span className="text-purple-300">({exercise.reps})</span>
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Progress section */}
          <div className="flex gap-6 items-center mt-4 w-full max-md:flex-col max-md:max-w-full">
            {stepsExercise && (
              <ProgressCircle
                handlecompleteExercise={handleCompleteExercise}
                exercise={stepsExercise}
              />
            )}

            <div className="flex flex-col flex-1 shrink justify-center self-stretch w-full">
              <div className="max-w-full w-full">
                <div className="text-sm font-medium leading-loose text-purple-300 mb-2">
                  Today's Exercises
                </div>
                {filteredExercises.map((exercise) => (
                  <div
                    key={exercise._id}
                    className="flex gap-3 items-center pb-3 w-full"
                  >
                    {exercise.reps === exercise.completedReps ? (
                      <IoCheckmarkCircle className="text-green-400 w-5 h-5 flex-shrink-0" />
                    ) : (
                      <div className="w-5 h-5 rounded-full border-2 border-purple-400 flex-shrink-0"></div>
                    )}
                    <div className="self-stretch my-auto text-sm leading-6 text-white font-medium flex-1">
                      {exercise.name} ({exercise.reps})
                    </div>

                    {exercise.isVideoRequired && (
                      <button
                        onClick={() => handleCaptureClick(exercise._id, exercise.reps, exercise.name)}
                        className="flex items-center gap-1 px-3 py-1 bg-purple-900 hover:bg-purple-800 rounded-full text-xs text-white transition-colors"
                      >
                        <FiCamera className="w-3 h-3" />
                        Capture
                      </button>
                    )}
                    <button
                      onClick={() => handleCompleteExercise(exercise._id)}
                      className="text-xs px-3 py-1 bg-blue-900 hover:bg-blue-800 rounded-full text-white transition-colors"
                    >
                      Complete
                    </button>
                  </div>
                ))}
              </div>

              <div className="px-3.5 pt-3 pb-3 mt-2.5 w-full text-base leading-none text-white bg-[#2B1748] rounded-lg border border-[#3A225D] min-h-[61px]">
                <div className="flex flex-col gap-2">
                  <div className="flex justify-between items-center text-sm">
                    <span className="text-purple-300">Progress</span>
                    <span>{completionPercentage.toFixed(1)}% complete</span>
                  </div>
                  <div className="w-full h-2 bg-[#3A225D] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-purple-500 to-pink-500 rounded-full transition-all duration-300 ease-in-out"
                      style={{ width: `${completionPercentage}%` }}
                    ></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Stats section */}
          <div className="mt-6 w-full text-white max-md:max-w-full">
            <div className="flex gap-4 items-start max-md:flex-col max-md:max-w-full">
              <TimerActiveChallenge
                handleDeleteChallenge={handleDeleteChallenge}
                fetchedData={challengeData}
                className="flex-1"
              />

              <div className="flex gap-4 items-center px-4 py-2 whitespace-nowrap bg-purple-900/80 min-h-[74px] rounded-[140px] border border-[#4A2D7A] w-[225px] max-md:w-full max-md:px-5">
                <div className="bg-[#3A225D] p-2 rounded-full">
                  <FiGift className="text-white w-5 h-5" />
                </div>
                <div className="self-stretch my-auto">
                  <div className="text-xs text-purple-300">Rewards</div>
                  <div className="text-lg font-medium">{challengeData.rewardsEarned} Rs</div>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-center items-start px-3 py-2 mt-4 w-full text-sm leading-loose rounded-lg bg-[#2B1748] border border-[#3A225D] min-h-[58px] max-md:max-w-full">
              <div className="flex gap-2.5 items-center w-full">
                <div className="bg-[#3A225D] p-1.5 rounded-full">
                  <FiDollarSign className="text-white w-3 h-3" />
                </div>
                <div className="self-stretch my-auto">
                  <div className="text-xs text-purple-300">ETH Staked</div>
                  <div className="text-sm font-medium">{challengeData.ethStaked} ETH</div>
                </div>
              </div>
            </div>
          </div>

          {/* Claim button */}
          <div className="mt-6 mb-6 w-full">
            <button
              onClick={handleClaimReward}
              disabled={!allExercisesCompleted || isClaiming}
              className={`w-full py-3 rounded-lg font-medium text-white transition-all ${
                allExercisesCompleted
                  ? "bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 shadow-md"
                  : "bg-gray-700 cursor-not-allowed opacity-80"
              }`}
            >
              {isClaiming ? (
                <span className="flex items-center justify-center gap-2">
                  <FiLoader className="animate-spin" />
                  Claiming...
                </span>
              ) : (
                <span className="flex items-center justify-center gap-2">
                  <FiGift />
                  {allExercisesCompleted ? "Claim Reward" : "Complete All Exercises First"}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
      <ToastContainer />
    </>
  );
};

export default ActiveChallengeCard;