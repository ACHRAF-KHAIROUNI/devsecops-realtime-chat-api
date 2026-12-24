
import axios from "axios";
import dotenv from "dotenv";
dotenv.config();

// Liste de vos API keys (chargées depuis les variables d'environnement)
const getApiKeys = (): string[] => {
  if (process.env.HF_API_KEYS) {
    return process.env.HF_API_KEYS.split(",").map((k) => k.trim()).filter(Boolean);
  }
  if (process.env.HF_API_TOKEN) {
    return [process.env.HF_API_TOKEN.trim()];
  }
  return [];
};

const HUGGINGFACE_API_URL = process.env.HUGGINGFACE_API_URL || "https://api-inference.huggingface.co/models/google/gemma-2-9b-it";


export const getAIResponse = async (userInput: string): Promise<string> => {

  const prompt = `You are an AI assistant integrated into the ACHRAF and IKRAM real-time chat application. You always respond in a friendly, concise, and informative manner. When the user asks for more information or about functionalities, please include the following details as appropriate:

  - Users remain logged in for 30 days using secure JWT authentication with robust encryption and error handling.
  - All messages are encrypted before being stored in the database to ensure maximum data security.
  - The system employs advanced security measures, including password hashing with bcrypt, HTTPS communication, and server-side validation to protect user data.
  - The application is built to scale efficiently using Node.js clusters and MongoDB for fast, NoSQL data management.
  - Users can customize the look and feel of the application via settings available on the Dashboard.
  - The user profile is fully managed, allowing viewing and updating, including uploading a new profile picture via Cloudinary.
  - In private chats, users can choose a recipient, start a conversation, and share photos, with messages securely stored in the database.
  - For group messages, messages are transmitted instantly via secure WebSockets using Socket.io and are not stored permanently.
  - Online status is indicated in real-time by a green dot next to the user's profile picture.
  - Users can log out effortlessly with a dedicated logout button.
  - The mobile version provides almost all features except photo sharing, ensuring a responsive and accessible experience.
  - The frontend is built with React and Vite using Tailwind CSS for a modern, responsive UI/UX, while the backend is built with Node.js, Express, and TypeScript, ensuring high performance and maintainability.
  - The application is optimized for performance and scalability, with proper logging and error handling to provide a smooth real-time chat experience even during peak usage.
  - Future updates may include features like push notifications, advanced search, and additional customization options.
  - The application supports multiple languages and is designed with internationalization in mind.
  - The application's terms of use and privacy policies are strictly enforced, and it is proudly owned by ACHRAF and IKRAM.
  - Additionally, Achraf Ikram possesses extensive skills in programming and software development. He and his partner have expertise in:
     - Programming Languages: C, C++, JAVA, Python, JavaScript, SQL, PL/SQL.
     - Databases: MySQL, SQLite, MongoDB, Oracle (PL/SQL).
     - Backend Technologies: Node.js, PHP, Laravel, Django.
     - Frontend Technologies: HTML5, CSS3, TailwindCSS, React.
     - DevOps & Tools: Unix/Linux, Apache, Cloudinary, Git, and various other software.
  
  User: ${userInput}
  Assistant:`;
  

  let finalAnswer = "";
  const apiKeys = getApiKeys();

  // Boucle sur les API keys pour en essayer une qui renvoie une réponse valide
  for (const key of apiKeys) {
    try {
      const response = await axios.post(
        HUGGINGFACE_API_URL,
        { 
          inputs: prompt,
          parameters: {
            max_new_tokens: 350,
            temperature: 0.7,
            top_p: 0.95
          }
        },
        {
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
        }
      );

      // "Caster" response.data en any pour accéder à la propriété error
      const data = response.data as any;

      if (data && data.error) {
        if (typeof data.error === "string" && data.error.includes("exceeded your monthly included credits")) {
          console.error("An HF API key has reached its credit limit. Switching to the next key.");
          continue; // Passe à la clé suivante
        } else {
          console.error("Error from Hugging Face API:", data.error);
          return "Sorry, I cannot respond at the moment.";
        }
      }

      if (data && Array.isArray(data) && data.length > 0) {
        const fullText: string = data[0].generated_text || "";
        // Extraction de la réponse après le marqueur "Assistant:"
        const splitText = fullText.split("Assistant:");
        let answer = splitText.length > 1 ? splitText[1].trim() : fullText.trim();
        // Remplacer les astérisques par des balises angulaires
        answer = answer.replace(/\*(.*?)\*/g, "<$1>");
        finalAnswer = answer;
        break; // Réponse obtenue, sortir de la boucle
      }
    } catch (error: any) {
      if (
        error.response &&
        error.response.data &&
        error.response.data.error &&
        error.response.data.error.includes("exceeded your monthly included credits")
      ) {
        console.error("An HF API key has reached its credit limit. Switching to the next key.");
        continue;
      } else {
        console.error("Error with Hugging Face API:", error?.message || "Unknown error");
        return "Sorry, I cannot respond at the moment.";
      }
    }
  }

  if (!finalAnswer) {
    return "Sorry, I cannot respond at the moment.";
  }
  return finalAnswer;
};
