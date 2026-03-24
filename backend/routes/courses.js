import express from 'express';
import axios from 'axios';
import Course from '../models/Course.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_GLOBAL_LIMIT = 10;
const GROQ_WINDOW_MS = 60 * 60 * 1000;

let groqWindowStart = Date.now();
let groqRequestCount = 0;

const reserveGroqRequestSlot = () => {
    const now = Date.now();
    if (now - groqWindowStart >= GROQ_WINDOW_MS) {
        groqWindowStart = now;
        groqRequestCount = 0;
    }

    if (groqRequestCount >= GROQ_GLOBAL_LIMIT) {
        const retryAfterMs = Math.max(0, GROQ_WINDOW_MS - (now - groqWindowStart));
        const error = new Error(`Global Groq API rate limit reached (${GROQ_GLOBAL_LIMIT} requests/hour). Please try again later.`);
        error.statusCode = 429;
        error.code = 'GROQ_GLOBAL_RATE_LIMIT_EXCEEDED';
        error.retryAfterSeconds = Math.ceil(retryAfterMs / 1000);
        throw error;
    }

    groqRequestCount += 1;
};

const callGroqChatCompletions = async (payload, apiKey) => {
    reserveGroqRequestSlot();
    return axios.post(
        GROQ_API_URL,
        payload,
        {
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            }
        }
    );
};

// Generate Course
router.post('/generate', authenticateToken, async (req, res) => {
    try {
        const { topic, difficulty, modules, duration, focus } = req.body;

        if (!topic) {
            return res.status(400).json({ error: 'Topic is required' });
        }

        if (!process.env.GROQ_API_KEY) {
            return res.status(500).json({ error: 'GROQ_API_KEY not configured' });
        }

      
        const lessonCount = modules || 4;
        const difficultyLevel = difficulty || 'intermediate';
        const learningFocus = focus || 'balanced';

        const prompt = `Generate a comprehensive ${lessonCount}-lesson course on: ${topic}

Difficulty Level: ${difficultyLevel}
Learning Focus: ${learningFocus}

Create detailed, high-quality educational content suitable for serious learners. Each lesson should be comprehensive and thorough.
Do NOT output plain paragraphs only. Use a mix of:
- Short paragraphs
- Bullet lists
- Tables where helpful
- Fenced code blocks when relevant (especially for programming topics)

If the topic is programming/technical, include at least one fenced code block and one inline code example per lesson.
If the topic is a biography/person/history, keep content concise and include a "Quick Facts" bullet list and a brief timeline list.
Use headings to structure each lesson clearly.

Return ONLY valid JSON that EXACTLY matches this schema. Do not add or remove keys. Do not wrap anything in markdown fences. Do not include extra text.
All newline characters inside strings MUST be escaped as \\n. Do not use raw newlines inside strings.

Schema:
{
  "courseTitle": string,
  "lessons": [
    {
      "title": string,
      "content": string,
      "keyPoints": [string, string, string, string, string]
    }
  ]
}

Rules:
- "lessons" length MUST equal ${lessonCount}.
- "keyPoints" MUST be an array of exactly 5 strings (no objects).
- "content" MUST be markdown text only, not JSON, not YAML, not lists of objects.
- Do NOT invent additional sections outside the lesson content. Use markdown headings inside "content".
- Output must be valid JSON parseable by standard JSON parser.

Example output shape (values are placeholders; replace with real content):

{
  "courseTitle": "Professional course title",
  "lessons": [
    {
      "title": "Lesson title",
      "content": "# Lesson Title\\n\\nComprehensive 800-1200 word ${difficultyLevel}-level explanation covering:\\n\\n## Introduction\\n(Set context and explain why this topic matters)\\n\\n## Core Concepts\\n(Detailed explanation of main concepts with clear definitions)\\n\\n## Key Details\\n(In-depth coverage with examples${learningFocus !== 'theory' ? ', code snippets, and practical applications' : ' and theoretical foundations'})\\n\\n## Important Points\\n(Critical information students must understand)\\n\\n## Summary\\n(Recap key takeaways)\\n\\nInclude a mix of paragraphs, bullet lists, and at least one fenced code block when relevant. ${learningFocus === 'practical' ? 'Include practical examples and use cases.' : learningFocus === 'theory' ? 'Focus on theoretical understanding and concepts.' : 'Balance theory with practical examples.'}",
      "keyPoints": ["Comprehensive point 1 with details", "Comprehensive point 2 with details", "Comprehensive point 3 with details", "Comprehensive point 4 with details", "Comprehensive point 5 with details"]
    }
  ]
}

Important: Make each lesson content detailed and comprehensive (800-1200 words). Each lesson should be at least 8-12 paragraphs plus lists/examples. Use proper markdown formatting with ## headings, lists, tables, and code fences when relevant.`;

        // Call Groq API
        const response = await callGroqChatCompletions(
            {
                model: 'llama-3.1-8b-instant',
                messages: [
                    {
                        role: 'system',
                        content: 'You are a strict JSON generator. Output ONLY valid JSON that exactly matches the provided schema. No markdown fences, no commentary, no extra keys, no variations.'
                    },
                    {
                        role: 'user',
                        content: prompt
                    }
                ],
                temperature: 0.7,
                max_tokens: 8000
            },
            process.env.GROQ_API_KEY
        );

        const responseContent = response.data.choices[0].message.content;

        // parse the JSON response
        let courseData;
        const normalizeJsonStrings = (input) => {
            let result = '';
            let inString = false;
            let escaped = false;
            for (let i = 0; i < input.length; i += 1) {
                const ch = input[i];
                if (escaped) {
                    result += ch;
                    escaped = false;
                    continue;
                }
                if (ch === '\\') {
                    result += ch;
                    escaped = true;
                    continue;
                }
                if (ch === '"') {
                    inString = !inString;
                    result += ch;
                    continue;
                }
                if (inString) {
                    if (ch === '\n') {
                        result += '\\n';
                        continue;
                    }
                    if (ch === '\r') {
                        result += '\\r';
                        continue;
                    }
                    if (ch === '\t') {
                        result += '\\t';
                        continue;
                    }
                }
                result += ch;
            }
            return result;
        };

        const fixInvalidEscapes = (input) => {
            let result = '';
            let inString = false;
            let escaped = false;
            for (let i = 0; i < input.length; i += 1) {
                const ch = input[i];
                if (escaped) {
                    const next = ch;
                    const isValidEscape = ['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u'].includes(next);
                    if (!isValidEscape) {
                        result += '\\\\' + next;
                    } else {
                        result += '\\' + next;
                    }
                    escaped = false;
                    continue;
                }
                if (ch === '\\') {
                    if (inString) {
                        escaped = true;
                        continue;
                    }
                    result += ch;
                    continue;
                }
                if (ch === '"') {
                    inString = !inString;
                    result += ch;
                    continue;
                }
                result += ch;
            }
            if (escaped) {
                result += '\\';
            }
            return result;
        };

        const parseCourseJson = (raw) => {
            // Aggressive JSON cleaning
            let cleanedContent = raw
                .replace(/```json\n?/gi, '')  // Remove ```json
                .replace(/```\n?/g, '')        // Remove ```
                .replace(/```c\n?/gi, '')      // Remove ```c
                .trim();

            // Remove any text before first { and after last }
            const firstBrace = cleanedContent.indexOf('{');
            const lastBrace = cleanedContent.lastIndexOf('}');
            if (firstBrace !== -1 && lastBrace !== -1) {
                cleanedContent = cleanedContent.substring(firstBrace, lastBrace + 1);
            }

            // Fix common escape issues
            cleanedContent = cleanedContent
                .replace(/\\\*/g, '*')         // Fix \* to *
                .replace(/\\'/g, "'")          // Fix \' to '
                .replace(/\t/g, ' ');          // Replace tabs with space

            cleanedContent = normalizeJsonStrings(cleanedContent);
            cleanedContent = fixInvalidEscapes(cleanedContent);
            return JSON.parse(cleanedContent);
        };

        try {
            courseData = parseCourseJson(responseContent);
        } catch (parseError) {
            console.error('JSON Parse Error:', parseError);
            console.error('Raw Response (first 1000 chars):', responseContent.substring(0, 1000));
            try {
                const repairResponse = await callGroqChatCompletions(
                    {
                        model: 'llama-3.1-8b-instant',
                        messages: [
                            {
                                role: 'system',
                                content: 'Fix invalid JSON. Return ONLY valid JSON that matches the input schema. No markdown fences.'
                            },
                            {
                                role: 'user',
                                content: `Fix this JSON:\n\n${responseContent}`
                            }
                        ],
                        temperature: 0.2,
                        max_tokens: 8000,
                        response_format: { type: 'json_object' }
                    },
                    process.env.GROQ_API_KEY
                );
                const repairedContent = repairResponse.data.choices[0].message.content;
                courseData = JSON.parse(repairedContent);
            } catch (repairError) {
                console.error('JSON Repair Error:', repairError.response?.data || repairError.message);
                return res.status(500).json({
                    error: 'Failed to parse AI response',
                    details: 'The AI returned invalid JSON. Please try a different topic or try again.'
                });
            }
        }

        if (courseData.lessons && courseData.lessons.length > 0) {
            courseData.lessons = courseData.lessons.map((lesson) => ({
                ...lesson,
                content: typeof lesson.content === 'string' ? lesson.content : JSON.stringify(lesson.content, null, 2),
                keyPoints: Array.isArray(lesson.keyPoints) ? lesson.keyPoints : []
            }));
        }

        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

        const jsonBlockToMarkdown = (title, block) => {
            const lines = [];
            if (title) lines.push(`## ${title}`);
            if (block && typeof block === 'object' && !Array.isArray(block)) {
                if (typeof block.text === 'string' && block.text.trim()) {
                    lines.push(block.text.trim());
                }
                if (Array.isArray(block.keyPoints) && block.keyPoints.length > 0) {
                    const items = block.keyPoints.map((item) => {
                        if (typeof item === 'string') return `- ${item}`;
                        if (item && typeof item === 'object') {
                            const label = item.type || item.concept || item.point || item.title || item.name;
                            const desc = item.description || item.details || item.text;
                            if (label && desc) return `- **${label}**: ${desc}`;
                            if (label) return `- ${label}`;
                            if (desc) return `- ${desc}`;
                            return `- ${JSON.stringify(item)}`;
                        }
                        return `- ${String(item)}`;
                    });
                    lines.push(items.join('\n'));
                }
                return lines;
            }
            if (Array.isArray(block)) {
                const items = block.map((item) => `- ${typeof item === 'string' ? item : JSON.stringify(item)}`);
                lines.push(items.join('\n'));
                return lines;
            }
            if (block !== undefined && block !== null) {
                lines.push(String(block));
            }
            return lines;
        };

        const extractJsonBlock = (lines, startIndex) => {
            let buffer = '';
            let braceCount = 0;
            let inString = false;
            let escaped = false;
            let started = false;

            for (let i = startIndex; i < lines.length; i += 1) {
                const line = lines[i];
                buffer += (buffer ? '\n' : '') + line;

                for (let j = 0; j < line.length; j += 1) {
                    const ch = line[j];
                    if (escaped) {
                        escaped = false;
                        continue;
                    }
                    if (ch === '\\') {
                        escaped = true;
                        continue;
                    }
                    if (ch === '"') {
                        inString = !inString;
                        continue;
                    }
                    if (inString) continue;
                    if (ch === '{') {
                        braceCount += 1;
                        started = true;
                    } else if (ch === '}') {
                        braceCount -= 1;
                        if (started && braceCount === 0) {
                            return { jsonText: buffer, endIndex: i };
                        }
                    }
                }
            }
            return { jsonText: null, endIndex: startIndex };
        };

        const transformStructuredContentString = (content) => {
            const trimmed = content.trim();
            if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
                try {
                    const parsed = JSON.parse(trimmed);
                    const md = [];
                    if (Array.isArray(parsed)) {
                        parsed.forEach((block, idx) => md.push(...jsonBlockToMarkdown(`Section ${idx + 1}`, block), ''));
                    } else if (parsed && typeof parsed === 'object') {
                        Object.entries(parsed).forEach(([key, value]) => {
                            const title = key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
                            md.push(...jsonBlockToMarkdown(title, value), '');
                        });
                    }
                    const joined = md.join('\n').trim();
                    if (joined) return joined;
                } catch (err) {
                 
                }
            }

            const lines = content.split('\n');
            const output = [];
            let found = false;
            let i = 0;
            const isTitleLine = (line) => {
                if (!line) return false;
                if (line.startsWith('#')) return false;
                if (line.startsWith('- ')) return false;
                if (line.startsWith('```')) return false;
                if (line.startsWith('|') && line.endsWith('|')) return false;
                return true;
            };

            while (i < lines.length) {
                const line = lines[i];
                const trimmedLine = line.trim();
                if (trimmedLine === '') {
                    output.push(line);
                    i += 1;
                    continue;
                }

                if (isTitleLine(trimmedLine)) {
                    let j = i + 1;
                    while (j < lines.length && lines[j].trim() === '') j += 1;
                    if (j < lines.length && lines[j].trim().startsWith('{')) {
                        const { jsonText, endIndex } = extractJsonBlock(lines, j);
                        if (jsonText) {
                            try {
                                const parsed = JSON.parse(jsonText);
                                output.push(...jsonBlockToMarkdown(trimmedLine, parsed), '');
                                found = true;
                                i = endIndex + 1;
                                continue;
                            } catch (err) {
                                
                            }
                        }
                    }
                }

                output.push(line);
                i += 1;
            }

            if (found) return output.join('\n').trim();
            return content;
        };

        const lessonContentToMarkdown = (content) => {
            if (typeof content === 'string') {
                return transformStructuredContentString(content);
            }
            if (!content || typeof content !== 'object') return String(content || '');
            const sections = [];
            for (const [key, value] of Object.entries(content)) {
                const title = key
                    .replace(/_/g, ' ')
                    .replace(/\b\w/g, (c) => c.toUpperCase());
                sections.push(`## ${title}`);
                if (Array.isArray(value)) {
                    sections.push(value.map((item) => `- ${item}`).join('\n'));
                } else if (value && typeof value === 'object') {
                    sections.push(JSON.stringify(value, null, 2));
                } else {
                    sections.push(String(value));
                }
                sections.push('');
            }
            return sections.join('\n').trim();
        };

        const normalizeLesson = (lesson) => {
            const normalized = { ...lesson };
            normalized.content = lessonContentToMarkdown(normalized.content);
            if (!Array.isArray(normalized.keyPoints)) normalized.keyPoints = [];
            return normalized;
        };

        const expandLessonIfNeeded = async (lesson, index) => {
            const content = lesson?.content || '';
            const isTooShort = content.length < 1800;
            if (!isTooShort) return lesson;

            try {
                const expandResponse = await callGroqChatCompletions(
                    {
                        model: 'llama-3.1-8b-instant',
                        messages: [
                            {
                                role: 'system',
                                content: 'Return ONLY valid JSON. Expand the lesson to be comprehensive and professional with headings, lists, and code blocks where relevant.'
                            },
                            {
                                role: 'user',
                                content: `Expand this lesson to 800-1200 words, keeping the same topic and structure. Return JSON with keys: title, content, keyPoints.\n\nLesson:\n${JSON.stringify(lesson)}`
                            }
                        ],
                        temperature: 0.6,
                        max_tokens: 6000,
                        response_format: { type: 'json_object' }
                    },
                    process.env.GROQ_API_KEY
                );
                const expanded = expandResponse.data.choices[0].message.content;
                const parsed = JSON.parse(expanded);
                return normalizeLesson(parsed);
            } catch (expandError) {
                const details = expandError.response?.data || expandError.message;
                console.error(`Lesson ${index + 1} expansion error:`, details);
                if (details?.error?.code === 'rate_limit_exceeded') {
                    await sleep(400);
                    try {
                        const retry = await callGroqChatCompletions(
                            {
                                model: 'llama-3.1-8b-instant',
                                messages: [
                                    {
                                        role: 'system',
                                        content: 'Return ONLY valid JSON. Expand the lesson to be comprehensive and professional with headings, lists, and code blocks where relevant.'
                                    },
                                    {
                                        role: 'user',
                                        content: `Expand this lesson to 800-1200 words, keeping the same topic and structure. Return JSON with keys: title, content, keyPoints.\n\nLesson:\n${JSON.stringify(lesson)}`
                                    }
                                ],
                                temperature: 0.6,
                                max_tokens: 6000,
                                response_format: { type: 'json_object' }
                            },
                            process.env.GROQ_API_KEY
                        );
                        const retryContent = retry.data.choices[0].message.content;
                        const retryParsed = JSON.parse(retryContent);
                        return normalizeLesson(retryParsed);
                    } catch (retryError) {
                        console.error(`Lesson ${index + 1} retry error:`, retryError.response?.data || retryError.message);
                    }
                }
                return normalizeLesson(lesson);
            }
        };

        // Expand short lessons
        if (courseData.lessons && courseData.lessons.length > 0) {
            const expandedLessons = [];
            for (let i = 0; i < courseData.lessons.length; i += 1) {
                const expanded = await expandLessonIfNeeded(courseData.lessons[i], i);
                expandedLessons.push(normalizeLesson(expanded));
                await sleep(120);
            }
            courseData.lessons = expandedLessons;
        }

        // Save to MongoDB
        try {
            const course = new Course({
                ...courseData,
                topic: topic,
                userId: req.user.id
            });
            const savedCourse = await course.save();
            console.log('✅ Course saved to database:', savedCourse._id);

            res.json({
                ...courseData,
                courseId: savedCourse._id
            });
        } catch (dbError) {
            console.error('Database save error:', dbError);
            // Still return the course even if save fails
            res.json(courseData);
        }

    } catch (error) {
        console.error('Error generating course:', error.response?.data || error.message);
        if (error.code === 'GROQ_GLOBAL_RATE_LIMIT_EXCEEDED') {
            if (error.retryAfterSeconds) {
                res.set('Retry-After', String(error.retryAfterSeconds));
            }
            return res.status(429).json({
                error: 'Grok API global rate limit reached',
                details: `${GROQ_GLOBAL_LIMIT} requests/hour shared across all users. Please retry later.`
            });
        }
        res.status(500).json({
            error: 'Failed to generate course',
            details: error.response?.data || error.message
        });
    }
});

// Get all courses for the current user
router.get('/', authenticateToken, async (req, res) => {
    try {
        const courses = await Course.find({ userId: req.user.id })
            .select('courseTitle topic lessons createdAt views')
            .sort({ createdAt: -1 })
            .limit(20);
        res.json(courses);
    } catch (error) {
        console.error('Error fetching courses:', error);
        res.status(500).json({ error: 'Failed to fetch courses' });
    }
});

// Get specific course by ID (current user only)
router.get('/:id', authenticateToken, async (req, res) => {
    try {
        const course = await Course.findOne({ _id: req.params.id, userId: req.user.id });
        if (!course) {
            return res.status(404).json({ error: 'Course not found' });
        }

        // Increment views
        course.views += 1;
        await course.save();

        res.json(course);
    } catch (error) {
        console.error('Error fetching course:', error);
        res.status(500).json({ error: 'Failed to fetch course' });
    }
});

// Delete specific course by ID (current user only)
router.delete('/:id', authenticateToken, async (req, res) => {
    try {
        const course = await Course.findOneAndDelete({ _id: req.params.id, userId: req.user.id });
        if (!course) {
            return res.status(404).json({ error: 'Course not found' });
        }
        res.json({ success: true });
    } catch (error) {
        console.error('Error deleting course:', error);
        res.status(500).json({ error: 'Failed to delete course' });
    }
});

export default router;
