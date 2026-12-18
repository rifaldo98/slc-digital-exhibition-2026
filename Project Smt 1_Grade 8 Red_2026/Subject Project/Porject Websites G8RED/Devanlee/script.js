let visitorName = "Learner";
let quizScore = 0;
let totalQuestions = 3;

function personalizeUser() {
  let inputName = window.prompt("What is your name?");

  if (inputName !== null && inputName.trim() !== "") {
    visitorName = inputName.trim();
    document.getElementById("welcome-banner").textContent =
      "Welcome, " + visitorName + "! Ready to explore and test your knowledge?";
    window.alert("Awesome! Your personalized dashboard is ready, " + visitorName + ".");
  } else {
    window.alert("No name entered. Continuing as " + visitorName + ".");
  }
}

function revealFact(cardNumber) {
  if (cardNumber === 1) {
    document.getElementById("fact-1").textContent =
      "Bonus Fact: One day on Venus is longer than one full year on Venus!";
  } else if (cardNumber === 2) {
    document.getElementById("fact-2").textContent =
      "Bonus Fact: Hot water can sometimes freeze faster than cold water (the Mpemba effect).";
  } else if (cardNumber === 3) {
    document.getElementById("fact-3").textContent =
      "Bonus Fact: JavaScript was created in just 10 days in 1995!";
  }
}

function startQuiz() {
  let readyToStart = window.confirm(
    "Hello " + visitorName + "! Are you ready to start the 3-question BrainSpark Quiz?"
  );

  if (!readyToStart) {
    window.alert("No problem! Review the learning cards and start whenever you are ready.");
    return;
  }

  quizScore = 0;

  let answer1 = window.prompt("Question 1: How many official planets are in our solar system? (Enter a number)");
  let numAnswer1 = parseInt(answer1);

  if (numAnswer1 === 8) {
    quizScore += 10;
    window.alert("Correct! There are 8 official planets. (+10 points)");
  } else {
    window.alert("Not quite! The correct answer is 8 planets.");
  }

  let answer2 = window.prompt("Question 2: At what temperature in °C does pure water boil at sea level? (Enter a number)");
  let numAnswer2 = parseInt(answer2);

  if (numAnswer2 === 100) {
    quizScore += 10;
    window.alert("Spot on! Water boils at 100°C. (+10 points)");
  } else {
    window.alert("Oops! Pure water boils at 100°C.");
  }

  let answer3 = window.prompt("Question 3: Which HTML version is used for modern websites? Enter just the number (e.g., 3, 4, or 5):");
  let numAnswer3 = parseInt(answer3);

  if (numAnswer3 === 5) {
    quizScore += 10;
    window.alert("Correct! HTML5 is the modern web standard. (+10 points)");
  } else {
    window.alert("Incorrect! The modern standard is HTML5 (5).");
  }

  let maxScore = totalQuestions * 10;
  let percentage = Math.round((quizScore / maxScore) * 100);

  document.getElementById("score-display").textContent =
    quizScore + " / " + maxScore + " points (" + percentage + "%)";

  let message = "";
  if (quizScore === 30) {
    message = "Outstanding, " + visitorName + "! You scored 100% — Genius Rank!";
  } else if (quizScore >= 20) {
    message = "Great job, " + visitorName + "! You passed with a strong score.";
  } else {
    message = "Good try, " + visitorName + "! Read the topic cards above and try again.";
  }

  document.getElementById("grade-feedback").textContent = message;
  window.alert("Quiz Complete!\nFinal Score: " + quizScore + "/" + maxScore + " (" + percentage + "%)\n" + message);
}

function resetQuiz() {
  let confirmReset = window.confirm("Are you sure you want to reset your quiz score to 0?");
  if (confirmReset) {
    quizScore = 0;
    document.getElementById("score-display").textContent = "0 / 30 points (0%)";
    document.getElementById("grade-feedback").textContent = "Score reset! Click 'Start Interactive Quiz' to play again.";
  }
}

function calculateStudyXP() {
  let rawHours = document.getElementById("study-hours").value;
  let hours = parseFloat(rawHours);

  if (isNaN(hours) || hours <= 0) {
    window.alert("Please enter a valid number of hours greater than 0 (for example: 1.5).");
    return;
  }

  let totalMinutes = hours * 60;
  let earnedXP = totalMinutes * 10;
  let rank = "";

  if (hours >= 2) {
    rank = "Master Scholar";
  } else if (hours >= 1) {
    rank = "Dedicated Learner";
  } else {
    rank = "Quick Starter";
  }

  document.getElementById("xp-result").innerHTML =
    "<strong>" + visitorName + "'s Study Plan:</strong> " + hours + " hour(s) = <strong>" +
    totalMinutes + " minutes</strong>.<br>You will earn <strong>" + earnedXP +
    " XP</strong> (Rank: <strong>" + rank + "</strong>)!";
}