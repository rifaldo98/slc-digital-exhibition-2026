// Feature 1: Interactive greeting using prompt() and alert()
function greetFan() {
    let userName = prompt("What is your name?");
    let favoriteTeam = prompt("What is your favorite basketball team? (e.g., Lakers, Warriors, Celtics)");

    if (userName && favoriteTeam) {
        alert("Welcome to Hoops Central, " + userName + "! Go " + favoriteTeam + "!");
    } else {
        alert("Welcome to Hoops Central, Basketball Fan!");
    }
}

// Feature 2: Basketball Stats Calculator (PPG & Shooting Accuracy)
function calculateStats() {
    // Window confirm() method
    let isReady = confirm("Ready to calculate a basketball player's Points Per Game (PPG)?");
    if (!isReady) {
        return;
    }

    // Window prompt() methods to gather user input
    let playerName = prompt("Enter the basketball player's name:");
    let totalPointsInput = prompt("Enter total points scored:");
    let gamesPlayedInput = prompt("Enter total games played:");
    let targetAccuracyInput = prompt("Enter shooting accuracy percentage (e.g., 47.5 for 47.5%):");

    // Converting text inputs to numbers using parseInt() and parseFloat()
    let totalPoints = parseInt(totalPointsInput);
    let gamesPlayed = parseInt(gamesPlayedInput);
    let targetAccuracy = parseFloat(targetAccuracyInput);

    // Input validation
    if (isNaN(totalPoints) || isNaN(gamesPlayed) || isNaN(targetAccuracy) || gamesPlayed <= 0) {
        alert("Invalid input! Please enter valid numbers and ensure games played is greater than 0.");
        return;
    }

    // Arithmetic operators (/, *) and Comparison operator (>=)
    let ppg = totalPoints / gamesPlayed;
    let seasonProjection = ppg * 82; // 82 games in a standard NBA regular season
    let playerTier = (ppg >= 20) ? "All-Star Caliber Player ⭐" : "Solid Rotation Player 🏀";

    // Displaying results dynamically on the webpage
    let resultBox = document.getElementById("stats-result");
    resultBox.innerHTML = 
        "<strong>Player Scouting Report: " + (playerName || "Player") + "</strong><br>" +
        "Points Per Game (PPG): <strong>" + ppg.toFixed(1) + " PPG</strong><br>" +
        "82-Game Season Projection: <strong>" + seasonProjection.toFixed(0) + " points</strong><br>" +
        "Field Goal Accuracy: <strong>" + targetAccuracy + "%</strong><br>" +
        "Performance Tier: <strong>" + playerTier + "</strong>";

    // Window alert() method for final summary
    alert("Calculation complete! " + (playerName || "Player") + " averages " + ppg.toFixed(1) + " PPG.");
}