# Hula Doodle

**You draw. The AI guesses.** "Hula" is Filipino for "guess".

Hula Doodle is a web page where you draw a picture and a neural network guesses what it is, live, while you draw.

**Live app:** coming soon

## What it does

- Guesses your drawing while you draw, and shows its top 3 answers with confidence scores
- Recognizes 20 categories: airplane, apple, bicycle, butterfly, car, cat, clock, eyeglasses, fish, flower, guitar, house, ice cream, key, ladder, pizza, star, sun, tree, umbrella
- Shows "what the AI sees": your drawing shrunk to the 28 x 28 picture that the network receives
- **Challenge mode:** 5 random words, 20 seconds each. You win a round when the AI's first guess is your word with at least 60% confidence, 3 guesses in a row. At the end you see your score and your 5 drawings.
- Works with a mouse or a finger, on laptops and phones

## How it works

1. A small convolutional neural network was trained in Google Colab on 200,000 drawings (10,000 per category) from The Quick, Draw! Dataset.
2. The trained model was exported to the TensorFlow.js format (the `model` folder).
3. The web page loads the model with TensorFlow.js. The network runs **inside your browser**. There is no server, no database, and no API key.
4. Each time you draw, the page turns your lines into a 28 x 28 white-on-black picture, prepared the same way as the training data, and asks the model for its 20 scores.

## Files

| File | What it does |
|---|---|
| `index.html` | Page structure |
| `style.css` | Colors and layout |
| `app.js` | Drawing, guessing, and Challenge mode |
| `model/model.json` | Design of the network |
| `model/group1-shard1of1.bin` | What the network learned (226,324 numbers) |
| `model/labels.json` | The 20 category names |

## Run it on your computer

1. Install Python.
2. Open a terminal in this folder and run:

   ```
   python -m http.server 8000
   ```

   On Windows, you can use `py -m http.server 8000` instead.

3. Open http://localhost:8000 in your browser.

Do not open `index.html` with a double-click. The model will not load that way.

## Model results

| Measure | Result |
|---|---|
| Test accuracy (first guess correct) | **93.19%** |
| Random guessing | 5% |

## Known limits

- It only knows 20 categories. Anything else gets guessed as one of those 20.
- It works best with simple doodles of one object, like the ones in the dataset.
- High confidence does not always mean the guess is right.
- The page needs an internet connection to load TensorFlow.js.

## Credits

- **Data:** The Quick, Draw! Dataset, by Google, Inc., Creative Commons Attribution 4.0 International, https://github.com/googlecreativelab/quickdraw-dataset
- **Libraries:** TensorFlow with Keras (training) and TensorFlow.js (in the browser)
- **Tools:** Google Colab, VS Code, GitHub, Vercel
- **AI assistance:** Claude
- Built for PTF04 (Professional Track 4), College of Computer Studies, Angeles University Foundation
